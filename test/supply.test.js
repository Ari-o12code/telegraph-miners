import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { CHAINS } from "../miners/chain/chains.js";
import { patience } from "../miners/chain/rpc.js";
import { ROWS } from "../miners/stocks/feeds.js";
import stocks from "../miners/stocks/index.js";
import { parseTicker, share } from "../miners/stocks/share.js";
import { minedAt, parseToken, totalSupply } from "../miners/supply/count.js";
import supply from "../miners/supply/index.js";
import { TOKENS } from "../miners/supply/tokens.js";
import { whySupply } from "../miners/supply/why.js";
import { call, get, json } from "./helpers.js";

patience.pauses = [1, 1];
afterEach(() => mock.restoreAll());
const word = (value) => BigInt(value).toString(16).padStart(64, "0");
const text = (value) => `0x${word(32)}${word(value.length)}${Buffer.from(value).toString("hex").padEnd(64, "0")}`;
const BLOCK = { number: "0x10", timestamp: "0x6950f000" };

// A chain where only one contract is a token.
const token = ({ address, units, decimals = 18, symbol = "UNI", host = "" }) => mock.method(globalThis, "fetch", async (url, { body }) => json([JSON.parse(body)].flat().map(({ id, method, params }) => {
  if (method !== "eth_call") return { id, result: BLOCK };
  if (params[0].to !== address || !new URL(url).hostname.includes(host)) return { id, result: "0x" };
  return { id, result: { "0x18160ddd": `0x${word(units)}`, "0x313ce567": `0x${word(decimals)}`, "0x95d89b41": text(symbol) }[params[0].data] };
})));

test("reads a token and its chain from many ways of asking", () => {
  const wanted = {
    "UNI Ethereum": ["UNI", "What is the total supply of UNI on Ethereum?", "uniswap", "UNI, Ethereum mainnet"], "USDC Base": ["usdc on base", "USDC (Base)", "USDC chain id 8453"], "ARB Arbitrum One": ["ARB", "total supply of ARB"], "OP OP Mainnet": ["Verify the total supply of the OP token on Optimism"],
    "ENS Ethereum": ["Ethereum Name Service token supply"], "USDT BNB Smart Chain": ["USDT (BNB Chain)", "tether on bsc"], "LDO Ethereum": ["What's the current total supply of Lido DAO's LDO token?"], "POL Ethereum": ["POL"], "BTC bitcoin": ["bitcoin", "BTC"], "SOL solana": ["SOL", "solana"], "JUP solana": ["jup on solana"],
  };
  for (const [want, asked] of Object.entries(wanted)) for (const one of asked) { const { symbol, chain } = parseToken(one); assert.equal(`${symbol} ${chain.name ?? chain}`, want, one); }
  const contract = "0x1F9840a85d5aF5bf1D1762F925BDADdC4201F984";
  assert.deepEqual([parseToken(contract).chain.name, parseToken(`${contract} on Base`).chain.name, parseToken(`0x${"1".repeat(40)}`).chain], ["Ethereum", "Base", null]);
  for (const bad of ["zzz", "ETH", "tether on tron", "__proto__"]) assert.throws(() => parseToken(bad), { status: 422 }, bad);
  assert.throws(() => parseToken("0x1f98"), { status: 400 });
});

test("keeps a clean token list", () => {
  const rows = TOKENS.trim().split("\n").map((row) => row.split("|"));
  for (const [, chain, address, , ...rest] of rows) assert.ok(CHAINS[chain] && /^0x[0-9a-f]{40}$/.test(address) && rest.length === 0, address);
  assert.equal(new Set(rows.map(([symbol, chain]) => `${symbol.toUpperCase()} ${chain}`)).size, rows.length);
});

test("gives the supply in whole tokens", async () => {
  token({ address: "0x1f9840a85d5af5bf1d1762f925bdaddc4201f984", units: 10n ** 27n });
  const found = await totalSupply({ token: "UNI" });
  assert.deepEqual([found.total_supply, found.token, found.chain, found.decimals], [1e9, "UNI", "Ethereum", 18]);
  assert.match(found.answer, /^The total supply of UNI on Ethereum is 1,000,000,000 UNI, read from contract 0x1f98\w+ at block 16, /);
});

test("looks on every chain for an address with no chain, and says when it is no token", async () => {
  const address = `0x${"ab".repeat(20)}`;
  token({ address, units: 5_000_000, decimals: 6, symbol: "TEST", host: "base" });
  assert.deepEqual([(await totalSupply({ token: address })).chain, (await totalSupply({ token: address })).total_supply], ["Base", 5]);
  assert.equal((await call(supply, get(`/v1/supply?token=0x${"cd".repeat(20)}`))).body.code, "not_found");
  assert.equal((await call(supply, get(`/v1/supply?token=0x${"cd".repeat(20)}%20on%20Ethereum`))).body.code, "not_found");
});

test("reads a Solana token from its mint, and moves on when a node refuses", async () => {
  const answer = (type) => async (url) => (new URL(url).hostname.includes("publicnode") ? json({}, 403) : json({ result: { context: { slot: 7 }, value: { data: { parsed: { type, info: { supply: "123456", decimals: 3 } } } } } }));
  mock.method(globalThis, "fetch", answer("mint"));
  const found = await totalSupply({ token: "BONK on Solana" });
  assert.deepEqual([found.total_supply, found.chain, found.block_number, found.source], [123.456, "Solana", 7, "api.mainnet-beta.solana.com"]);
  mock.restoreAll();
  mock.method(globalThis, "fetch", answer("account"));
  await assert.rejects(totalSupply({ token: "BONK on Solana" }), { status: 404 });
});

test("counts Bitcoin from its block rewards", async () => {
  assert.deepEqual([minedAt(0), minedAt(209_999), minedAt(210_000), minedAt(7_000_000)], [5_000_000_000n, 1_050_000_000_000_000n, 1_050_002_500_000_000n, 2_099_999_997_690_000n]);
  mock.method(globalThis, "fetch", async (url) => (new URL(url).hostname === "mempool.space" ? json({}, 500) : json(930_000)));
  const found = await totalSupply({ token: "bitcoin" });
  assert.deepEqual([found.total_supply, found.source], [19_968_753.125, "blockstream.info"]);
});

test("reads a share from many ways of asking", () => {
  const wanted = { AAPL: ["AAPL", "apple", "Apple Inc."], TSLA: ["$TSLA", "What is Tesla's stock price?"], AMZN: ["Amazon (AMZN)"], MSFT: ["NASDAQ:MSFT"], COIN: ["price of COIN", "COIN"], NOW: ["NOW"], META: ["current price of META stock"] };
  for (const [ticker, asked] of Object.entries(wanted)) for (const one of asked) assert.equal(parseTicker(one), ticker, one);
  for (const bad of ["IBM", "Berkshire Hathaway (BRK.B)", "GOOG", "What is it NOW", "constructor"]) assert.throws(() => parseTicker(bad), { status: 422 }, bad);
  for (const row of ROWS.trim().split("\n")) { const [, chain, proxy, decimals] = row.split("|"); assert.ok(CHAINS[chain] && /^0x[0-9a-f]{40}$/.test(proxy) && Number(decimals) === 8, row); }
});

// Share feeds: each host answers with its own price and age in hours.
const feeds = (byHost) => mock.method(globalThis, "fetch", async (url, { body }) => {
  const [value, hours] = Object.entries(byHost).find(([host]) => new URL(url).hostname.includes(host))?.[1] ?? [];
  if (!value) return json({}, 500);
  return json(JSON.parse(body).map(({ id, method, params }) => ({ id, result: method !== "eth_call" ? BLOCK : params[0].data === "0x313ce567" ? `0x${word(8)}` : `0x${[1, value, 1, Math.floor(Date.now() / 1000 - hours * 3600), 1].map(word).join("")}` })));
});

test("takes the newest share price, and allows for a closed exchange but not a dead feed", async () => {
  feeds({ arbitrum: [34_000_000_000, 20], bsc: [34_412_345_678, 2] });
  const found = await share({ ticker: "AAPL" });
  assert.deepEqual([found.price_usd, found.network, found.ticker], [344.12, "BNB Smart Chain", "AAPL"]);
  assert.match(found.answer, /^Apple \(AAPL\) is \$344\.12 a share\. That is Chainlink's AAPL\/USD price on BNB Smart Chain, last updated .* UTC, .* ago\.$/);
  mock.restoreAll();
  feeds({ bsc: [34_412_345_678, 90] });
  assert.equal((await share({ ticker: "AAPL" })).price_usd, 344.12);
  mock.restoreAll();
  feeds({ bsc: [34_412_345_678, 200] });
  await assert.rejects(share({ ticker: "AAPL" }), { status: 503 });
  assert.equal((await call(stocks, get("/v1/share?ticker=zzz&question=How%20much%20is%20IBM%3F"))).body.code, "not_covered");
});

test("reads the chain from the question when the token doesn't name one", async () => {
  token({ address: "0x152649ea73beab28c5b49b26eb48f7ead6d4c898", units: 10n ** 24n });
  assert.equal((await totalSupply({ token: "CAKE", question: "How much CAKE is there on Ethereum?" })).chain, "Ethereum");
  assert.equal(parseToken("CAKE").chain.name, "BNB Smart Chain");
  assert.equal(parseToken("CAKE on Ethereum").chain.name, "Ethereum");
});

test("says why a supply or a balance moves, by how the token works", async () => {
  token({ units: 10n ** 24n });
  assert.match(whySupply("stETH", "Why did my balance go up on its own?"), /rebasing token from Lido.*shares/);
  assert.match(whySupply("wstETH", "Why doesn't my balance grow?"), /does not rebase/);
  assert.match(whySupply("UNI", "How does circulating supply differ from total supply?"), /Circulating supply leaves out/);
  assert.match(whySupply("WETH", "Why does the supply of WETH change every hour?"), /minted when ETH is deposited/);
  assert.equal(whySupply("UNI", "Why is it called UNI?"), null);
  assert.match((await totalSupply({ token: "ETH", question: "Why does the supply of ETH fall in some weeks?" })).answer, /EIP-1559/);
  // "Balance" is also the name of a token.
  assert.throws(() => parseToken("why can my balance change overnight"), { code: "not_covered" });
});
