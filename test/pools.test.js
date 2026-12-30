import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import service from "../miners/pools/index.js";
import { patience as nodes } from "../miners/chain/rpc.js";
import { parseNetwork, parsePair, patience, readPool } from "../miners/pools/pools.js";
import { call, get, json, mockFetch } from "./helpers.js";

Object.assign(patience, { once: 1, pauses: [1], extra: 20 });
nodes.pauses = [1];
afterEach(() => mock.restoreAll());
const USDC = "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48";
const WETH = "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2";
const FAKE = `0x${"99".repeat(20)}`;
const at = (n) => `0x${String(n).repeat(40)}`;
const pool = (n, name, reserve, { base = USDC, quote = WETH, dex = "uniswap_v3" } = {}) => ({ attributes: { address: at(n), name, reserve_in_usd: reserve }, relationships: { base_token: { data: { id: `eth_${base}` } }, quote_token: { data: { id: `eth_${quote}` } }, dex: { data: { id: dex } } } });

test("reads chains and pairs", () => {
  assert.deepEqual(["Ethereum", "BNB Chain", "arbitrum one", "Base network", "solana"].map((text) => parseNetwork(text).gecko), ["eth", "bsc", "arbitrum", "base", "solana"]);
  assert.throws(() => parseNetwork("Bitcoin"), { status: 422 });
  assert.deepEqual(parsePair("ETH/USDC 0.05% on Uniswap v3"), { tokens: ["WETH", "USDC"], fee: 0.05, venue: "uniswap", version: "3" });
  assert.deepEqual(parsePair("Uniswap v3 USDC-WETH 30 bps").tokens, ["USDC", "WETH"]);
  assert.throws(() => parsePair("liquidity"), { status: 400 });
});

test("reads a pool by address", async () => {
  mockFetch({ "api.geckoterminal.com": () => json({ data: pool(1, "WETH / USDC 0.05%", "58043845.3812") }) });
  const found = await readPool({ pool: at(1), chain: "Ethereum" });
  assert.equal(found.liquidity_usd, 58043845.38);
  assert.match(found.answer, /^The WETH \/ USDC 0\.05% pool on uniswap v3 \(Ethereum\) holds \$58,043,845 of liquidity/);
});

test("moves to the second source, and only says missing when both do", async () => {
  mockFetch({ "api.geckoterminal.com": () => json({}, 429), "api.dexscreener.com": () => json({ pairs: [{ pairAddress: at(1), dexId: "uniswap", baseToken: { symbol: "WETH" }, quoteToken: { symbol: "USDC" }, liquidity: { usd: 5 } }] }) });
  assert.equal((await readPool({ pool: at(1), chain: "eth" })).source, "DexScreener");
  await assert.rejects(readPool({ pool: at(2), chain: "eth" }), { status: 503 });
  mock.restoreAll();
  mockFetch({ "api.geckoterminal.com": () => json({}, 404), "api.dexscreener.com": () => json({ pairs: null }) });
  await assert.rejects(readPool({ pool: at(1), chain: "eth" }), { status: 404 });
});

test("finds the deepest pool by name, and passes over look-alike tokens", async () => {
  mockFetch({ "api.geckoterminal.com": () => json({ data: [pool(2, "USDC / WETH 0.05%", "999999999", { base: FAKE }), pool(3, "WETH / USDC 0.3%", "400", { base: WETH, quote: USDC }), pool(4, "USDC / WETH 0.05%", "900"), pool(5, "USDC / WETH 0.05%", "100"), pool(6, "USDC / WETH 0.05%", "5000", { dex: "sushiswap-v3-ethereum" })] }) });
  const best = await readPool({ pool: "USDC/WETH 0.05% Uniswap v3", chain: "Ethereum" });
  assert.deepEqual([best.pool, best.liquidity_usd], [at(4), 900]);
  assert.match(best.answer, /2 pools fit that name/);
  assert.equal((await readPool({ pool: "ETH-USDC 0.3%", chain: "Ethereum" })).pool, at(3));
  await assert.rejects(readPool({ pool: "USDC/WETH 1%", chain: "Ethereum" }), { status: 404 });
});

test("finds the deepest pool among those listed for a known token", async () => {
  const pair = (n, usd, base = USDC, chainId = "ethereum") => ({ chainId, dexId: "uniswap", labels: ["v3"], pairAddress: at(n), baseToken: { symbol: "USDC", address: base }, quoteToken: { symbol: "WETH", address: WETH }, liquidity: { usd } });
  mockFetch({ "api.geckoterminal.com": () => json({}, 429), "api.dexscreener.com": () => json({ pairs: [pair(1, 9e9, FAKE), pair(2, 500), pair(3, 700), pair(4, 9e8, USDC, "base")] }) });
  const found = await readPool({ pool: "WETH/USDC", chain: "Ethereum" });
  assert.deepEqual([found.pool, found.liquidity_usd, found.source], [at(3), 700, "DexScreener"]);
  await assert.rejects(readPool({ pool: "WETH/USDC 0.05%", chain: "Ethereum" }), { status: 503 });
  await assert.rejects(readPool({ pool: "NOVA/WETH", chain: "Ethereum" }), { status: 503 });
  mock.restoreAll();
  mockFetch({ "api.dexscreener.com": () => json({ pairs: [] }), "api.geckoterminal.com": () => json({ data: [] }) });
  await assert.rejects(readPool({ pool: "NOVA/WETH", chain: "Ethereum" }), { status: 404 });
});

test("won't choose between two tokens with one name", async () => {
  mockFetch({ "api.geckoterminal.com": () => json({ data: [pool(1, "NOVA / WETH 1%", "900", { base: FAKE }), pool(2, "NOVA / WETH 1%", "5", { base: `0x${"88".repeat(20)}` })] }) });
  await assert.rejects(readPool({ pool: "NOVA/WETH", chain: "Ethereum" }), { status: 422, message: /More than one token/ });
});

test("reads a listed pair from DefiLlama's newest figure", async () => {
  const calls = mockFetch({ "yields.llama.fi": () => json({ status: "success", data: [{ timestamp: new Date().toISOString(), tvlUsd: 58493210.4, apy: 9 }] }) });
  const found = await readPool({ pool: "USDC/WETH 0.05% Uniswap v3", chain: "Ethereum" });
  assert.deepEqual([found.name, found.liquidity_usd, found.source, calls.length], ["USDC/WETH 0.05%", 58493210.4, "DefiLlama", 1]);
  assert.match(found.answer, /^The USDC\/WETH 0\.05% pool on Uniswap v3 \(Ethereum\) holds \$58,493,210 of liquidity, from DefiLlama/);
});

test("works a pool out from its own balances when the lists are busy", async () => {
  const word = (value) => `0x${BigInt(value).toString(16).padStart(64, "0")}`;
  const nodes = { "0x0dfe1681": word(USDC), "0xd21220a7": word(WETH) };
  mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    if (url.hostname === "coins.llama.fi") return json({ coins: { [`ethereum:${USDC}`]: { price: 1, decimals: 6, symbol: "USDC", confidence: 0.99 }, [`ethereum:${WETH}`]: { price: 3000, decimals: 18, symbol: "WETH", confidence: 0.99 } } });
    if (!url.hostname.endsWith("publicnode.com")) return json({}, 429);
    return json(JSON.parse(init.body).map(({ id, method, params }) => ({ id, result: method === "eth_getBlockByNumber" ? { number: "0x1", timestamp: "0x1" } : method === "eth_getCode" ? (params[0] === at(1) ? "0x60" : "0x") : params[0].to === at(2) ? "0x" : params[0].data.startsWith("0x70a08231") ? word(params[0].to === USDC ? 5_000_000n : 10n ** 18n) : nodes[params[0].data] })));
  });
  const found = await readPool({ pool: at(1), chain: "Ethereum" });
  assert.deepEqual([found.liquidity_usd, found.name], [3005, "USDC / WETH"]);
  await assert.rejects(readPool({ pool: at(2), chain: "Ethereum" }), { status: 404, message: /no contract/ });
});

test("refuses unreadable figures and bad addresses", async () => {
  mockFetch({ "api.geckoterminal.com": () => json({ data: pool(1, "A / B", null) }), "api.dexscreener.com": () => json({ pairs: null }) });
  await assert.rejects(readPool({ pool: at(1), chain: "eth" }), { status: 503 });
  await assert.rejects(readPool({ pool: "0x1234", chain: "eth" }), { status: 400 });
  const { body } = await call(service, get(`/v1/liquidity?pool=${at(1)}&chain=nowhere`));
  assert.equal(body.code, "not_covered");
});

test("finds a named pair's biggest pool on the chain when the lists are busy", async () => {
  const word = (value) => `0x${BigInt(value).toString(16).padStart(64, "0")}`;
  const CAKE = "0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82";
  const WBNB = "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c";
  mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    if (url.hostname === "coins.llama.fi") return json({ coins: { [`bsc:${CAKE}`]: { price: 2, decimals: 18, symbol: "Cake", confidence: 0.99 }, [`bsc:${WBNB}`]: { price: 600, decimals: 18, symbol: "WBNB", confidence: 0.99 } } });
    if (!url.hostname.endsWith("publicnode.com")) return json({}, 429);
    const answer = ({ to, data }) => {
      if (data.startsWith("0x70a08231")) return word((to === CAKE ? 300n : 1n) * 10n ** 18n * (data.endsWith("21") ? 5n : 1n));
      return data.startsWith("0xe6a43905") ? word(`0x${"ab".repeat(19)}21`) : data.startsWith("0x1698ee82") && data.endsWith((2500).toString(16).padStart(64, "0")) ? word(`0x${"ab".repeat(19)}22`) : word(0);
    };
    return json(JSON.parse(init.body).map(({ id, params }) => ({ id, result: answer(params[0]) })));
  });
  const found = await readPool({ pool: "CAKE/WBNB on PancakeSwap", chain: "BSC" });
  assert.deepEqual([found.pool.endsWith("21"), found.liquidity_usd, found.venue], [true, 6000, "PancakeSwap v2"]);
  await assert.rejects(readPool({ pool: "NOVA/WBNB", chain: "BSC" }), { status: 503 });
});

test("names what a pool holds and trades", async () => {
  const pool = "0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640";
  mockFetch({
    "api.geckoterminal.com": () => json({}, 429),
    "api.dexscreener.com": () => json({ pairs: [{ pairAddress: pool, chainId: "ethereum", dexId: "uniswap", baseToken: { symbol: "WETH" }, quoteToken: { symbol: "USDC" }, liquidity: { usd: 5000, base: 1.25, quote: 2500 }, volume: { h24: 1234.5 } }] }),
  });
  const found = await readPool({ chain: "Ethereum", pool });
  assert.match(found.answer, /holds \$5,000 of liquidity, from DexScreener at .* UTC\. It is made up of 1\.25 WETH and 2,500 USDC\. The pool traded \$1,235 in the last 24 hours\.$/);
  assert.deepEqual([found.tokens, found.volume_24h_usd], [{ WETH: 1.25, USDC: 2500 }, 1234.5]);
});
