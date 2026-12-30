import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { detectWash } from "../miners/wash/detect.js";
import { fromWords, grade, readTrades } from "../miners/wash/signs.js";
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

test("wash: reads a pool's own trades", async () => {
  const pool = { id: "eth_0xaa", attributes: { address: "0xaa", name: "TEST / WETH 1%", volume_usd: { h24: "6000000" }, reserve_in_usd: "100000", transactions: { h24: { buys: 400, sells: 400, unique_traders: 4 } } } };
  mockFetch({ "api.geckoterminal.com": (url) => json({ data: url.pathname.endsWith("/trades") ? faked.map(({ wallet, kind, usd, at }) => ({ attributes: { tx_from_address: wallet, kind, volume_in_usd: String(usd), block_timestamp: new Date(at).toISOString() } })) : [pool] }) });
  const found = await detectWash({ subject: "TEST/WETH", question: "Is TEST/WETH being wash traded?" });
  assert.deepEqual([found.verdict, found.wash_volume_pct, found.subject], ["likely", 100, "TEST / WETH 1% on Ethereum"]);
  assert.match(found.answer, /^Yes\. Wash trading is likely in TEST/);
});

test("wash: answers general questions without a market", async () => {
  mockFetch({});
  assert.match((await detectWash({ subject: "Is wash trading illegal?" })).answer, /^Wash trading is illegal/);
  assert.match((await detectWash({ subject: "How can you detect wash trading in NFT markets?" })).answer, /holdings changed/);
});
