import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { detectWash } from "../miners/wash/detect.js";
import { fromWords, grade, gradeCollection, readMoves, readTrades } from "../miners/wash/signs.js";
import { json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const START = Date.parse("2026-12-30T00:00:00Z");
const trade = (wallet, kind, usd, i) => ({ wallet, kind, usd, at: START + i * 60_000 });
const faked = Array.from({ length: 60 }, (_, i) => trade(`w${i % 2}`, i % 4 < 2 ? "buy" : "sell", 1000, i));
const honest = Array.from({ length: 60 }, (_, i) => trade(`h${i}`, i % 3 ? "buy" : "sell", 50 + i * 37.7, i * i));

test("wash: tells trades that come back from trades that don't", () => {
  const found = readTrades(faked);
  assert.deepEqual([found.circular_pct, found.circular_wallets, found.steady], [100, 2, true]);
  assert.equal(grade(found).verdict, "likely");
  const fair = readTrades(honest);
  assert.equal(fair.circular_pct, 0);
  assert.equal(grade(fair).verdict, "no_clear_sign");
});

test("wash: judges a pattern told in words", () => {
  const told = fromWords("A token shows $90 million in daily volume with $1.2 million of liquidity, and 72% of the volume comes from three linked wallets.");
  assert.deepEqual([told.verdict, told.share], ["likely", 72]);
  assert.ok(told.signs.some((note) => note.includes("75 times")));
  assert.equal(fromWords("Volume rose after earnings with thousands of independent traders buying the shares").verdict, "no_clear_sign");
  assert.equal(fromWords("PEPE/WETH"), null);
});

const POOL = `0x${"aa".repeat(20)}`;
const [WETH, USDC] = ["0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48"];
const word = (value) => BigInt(value).toString(16).padStart(64, "0");
const text = (name) => `0x${word(32)}${word(name.length)}${Buffer.from(name).toString("hex").padEnd(64, "0")}`;
const minus = (value) => ((1n << 256n) - BigInt(value)).toString(16);
const answer = (swaps) => ({ method, params: [first, second] }) => {
  const to = first?.to?.toLowerCase();
  const data = first?.data ?? "";
  if (method === "eth_getCode") return to || first.toLowerCase() === POOL ? "0x6000" : "0x";
  if (method === "eth_getBlockByNumber") return { number: first === "latest" ? "0x10000" : first, timestamp: `0x${(1_798_600_000 - (0x10000 - (first === "latest" ? 0x10000 : Number(first))) * 12).toString(16)}` };
  if (method === "eth_getLogs") return swaps;
  if (method === "eth_getTransactionByHash") return { from: `0x${String(Number(first) % 4 < 2 ? 1 : 2).repeat(40)}` };
  if (method !== "eth_call" || second !== "latest") return null;
  if (data === "0x0dfe1681") return `0x${WETH.slice(2).padStart(64, "0")}`;
  if (data === "0xd21220a7") return `0x${USDC.slice(2).padStart(64, "0")}`;
  if (data === "0x95d89b41") return text(to === WETH ? "WETH" : "USDC");
  if (data === "0x313ce567") return to === POOL ? "0x" : `0x${word(to === WETH ? 18 : 6)}`;
  if (data === "0xddca3f43") return `0x${word(500)}`;
  if (data.startsWith("0x70a08231")) return `0x${word(to === WETH ? 10n ** 18n : 3_000_000_000n)}`;
  return "0x";
};

test("wash: reads a pool's swaps from the chain", async () => {
  const swaps = Array.from({ length: 80 }, (_, i) => {
    const [coin, cash] = [10n ** 18n, 3_000_000_000n];
    return { topics: ["0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67"], data: `0x${i % 2 ? word(coin) + minus(cash) : minus(coin) + word(cash)}${word(1)}${word(1)}${word(1)}`, transactionHash: `0x${word(i)}`, blockNumber: `0x${(0x10000 - 80 + i).toString(16)}` };
  });
  const node = async (_, { body }) => json(JSON.parse(body).map(({ id, ...one }) => ({ jsonrpc: "2.0", id, result: answer(swaps)(one) })));
  mockFetch({ "ethereum-rpc.publicnode.com": node });
  const found = await detectWash({ subject: `${POOL} on Ethereum`, question: "Is this pool being wash traded?" });
  assert.deepEqual([found.verdict, found.wash_volume_pct, found.subject, found.trades_read], ["likely", 100, "WETH / USDC 0.05% on Ethereum", 80]);
  assert.match(found.answer, /^Yes\. Wash trading is likely in WETH/);
});

test("wash: finds pieces of a collection that come back", () => {
  const moves = Array.from({ length: 30 }, (_, i) => ({ from: i % 2 ? "b" : "a", to: i % 2 ? "a" : "b", piece: "7" }));
  const found = readMoves(moves);
  assert.deepEqual([found.returned, found.pairs, gradeCollection(found).verdict], [29, 1, "likely"]);
  assert.equal(gradeCollection(readMoves(moves.map((_, i) => ({ from: `w${i}`, to: `w${i + 1}`, piece: String(i) })))).verdict, "no_clear_sign");
});

test("wash: still answers when a market can't be read", async () => {
  mockFetch({ "api.geckoterminal.com": () => json({}, 429) });
  const found = await detectWash({ subject: "WIF/SOL" });
  assert.equal(found.verdict, "unknown");
  assert.match(found.answer, /couldn't read WIF\/SOL's trades/);
});

test("wash: answers general questions without a market", async () => {
  mockFetch({});
  assert.match((await detectWash({ subject: "Is wash trading illegal?" })).answer, /^Wash trading is illegal/);
  assert.match((await detectWash({ subject: "How can you detect wash trading in NFT markets?" })).answer, /holdings changed/);
});
