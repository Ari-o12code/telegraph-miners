import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { keccak256 } from "../miners/chain/keccak.js";
import { patience } from "../miners/chain/rpc.js";
import service from "../miners/lending/index.js";
import { parseProject, supplyYield, yearly } from "../miners/lending/yields.js";
import { findPair, findYield, nearestYield, ticker, waits } from "../lib/llama.js";
import { get, json, mockFetch, openLimits } from "./helpers.js";

patience.pauses = [1, 1];
Object.assign(waits, { short: [1], long: [1, 1] });
afterEach(() => mock.restoreAll());
const word = (value) => BigInt(value).toString(16).padStart(64, "0");
const text = (value) => `0x${word(32)}${word(value.length)}${Buffer.from(value).toString("hex").padEnd(64, "0")}`;
const BLOCK = { number: "0x10", timestamp: "0x6950f000", baseFeePerGas: "0x1" };
const selector = (name) => `0x${Buffer.from(keccak256(new TextEncoder().encode(name))).toString("hex").slice(0, 8)}`;

// Answer each call in a batch by its method and selector.
const node = (answers) => mock.method(globalThis, "fetch", async (url, { body }) => (new URL(url).hostname === "yields.llama.fi" ? json({}, 404) : json(JSON.parse(body).map(({ id, method, params }) => ({ id, result: method === "eth_getBlockByNumber" ? BLOCK : answers[params[0].data.slice(0, 10)] })))));
const reserve = (rate, token = 5) => `0x${[1, 1, rate, 1, 1, 1, 1, 1, token, 0].map(word).join("")}`;
const ask = (project, symbol, chain) => supplyYield({ project, symbol, chain });

test("uses the selectors the contracts publish", () => {
  const wanted = { "getReserveData(address)": "0x35ea6a75", "getUtilization()": "0x7eb71131", "getSupplyRate(uint256)": "0xd955759d", "baseToken()": "0xc55dae63", "symbol()": "0x95d89b41", "ssr()": "0x03607ceb", "dsr()": "0x487bf082" };
  for (const [name, hex] of Object.entries(wanted)) assert.equal(selector(name), hex, name);
});

test("turns a per-second rate into a yearly yield", () => {
  assert.ok(Math.abs(yearly(0.05 / 31_536_000) - 0.0512711) < 1e-6);
  assert.equal(yearly(0), 0);
});

test("reads Aave in basis points", async () => {
  node({ "0x35ea6a75": reserve(5n * 10n ** 25n), "0x95d89b41": text("USDC") });
  const found = await ask("aave-v3", "USDC", "Ethereum");
  assert.deepEqual([found.supply_apy, found.supply_apr_pct, found.unit], [512.71, 5, "basis points"]);
  assert.match(found.answer, /^The supply APY for USDC on Aave v3 \(Ethereum\) is 5\.13%, or 512\.71 basis points/);
});

test("reads Compound and savings rates", async () => {
  node({ "0x7eb71131": `0x${word(9n * 10n ** 17n)}`, "0xc55dae63": `0x${word(BigInt("0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48"))}`, "0x95d89b41": text("USDC"), "0xd955759d": `0x${word(1585489599n)}`, "0x03607ceb": `0x${word(10n ** 27n + 1585489599188229325n)}` });
  assert.ok(Math.abs((await ask("compound-v3", "USDC", "eth")).supply_apy - 512.71) < 0.1);
  assert.ok(Math.abs((await ask("sky", "USDS", "Ethereum")).supply_apy - 512.71) < 0.1);
});

test("refuses a wrong token, a missing market and an absurd rate", async () => {
  node({ "0x35ea6a75": reserve(5n * 10n ** 25n), "0x95d89b41": text("FAKE") });
  await assert.rejects(ask("aave", "USDC", "Ethereum"), { status: 503 });
  mock.restoreAll();
  node({ "0x35ea6a75": reserve(0, 0), "0x95d89b41": text("PEPE") });
  await assert.rejects(ask("aave", "PEPE", "Ethereum"), { status: 404 });
  mock.restoreAll();
  node({ "0x35ea6a75": reserve(9n * 10n ** 27n), "0x95d89b41": text("USDC") });
  await assert.rejects(ask("aave", "USDC", "Ethereum"), { status: 503 });
  for (const [project, symbol, chain] of [["uniswap", "USDC", "Ethereum"], ["spark", "USDC", "Base"], ["compound", "DAI", "Ethereum"], ["sky", "USDS", "Base"], ["aave", "NOPE", "Ethereum"], ["aave", "USDC", "Fantom"]]) await assert.rejects(ask(project, symbol, chain), { status: 422 }, project);
  assert.throws(() => parseProject("__proto__"), { status: 422 });
});

test("reads full coin names, and staking tokens by their coin", () => {
  assert.deepEqual(["USD Coin", "Tether (USDT)", "Wrapped Bitcoin", "$ETH", "PEPE"].map(ticker), ["USDC", "USDT", "WBTC", "$ETH", "PEPE"]);
  const found = (project, name, chain) => findYield({ project, symbol: ticker(name), chain })?.symbol;
  assert.deepEqual([found("Marinade", "Solana", "Solana"), found("Ankr", "Ether", "Ethereum"), found("Stader", "Polygon", "Polygon"), found("Aave", "USD", "Ethereum")], ["MSOL", "ANKRETH", "MATICX", undefined]);
  assert.equal(nearestYield({ project: "aave", symbol: "USDC" }).chain, "Ethereum");
  assert.equal(nearestYield({ project: "aave", symbol: "NOPE" }), null);
});

const chart = (point, at = Date.now()) => json({ status: "success", data: [{ timestamp: "2024-01-01T00:00:00.000Z", apy: 99, apyBase: 99 }, { timestamp: new Date(at).toISOString(), ...point }] });

test("finds a listed pool from the words people use", () => {
  const found = (project, symbol, chain) => { const row = findYield({ project, symbol, chain }); return row && [row.project, row.symbol, row.chain].join(" "); };
  assert.equal(found("Aave V3", "usdc", "Ethereum Mainnet"), "aave-v3 USDC Ethereum");
  assert.equal(found("Lido", "ETH", "eth"), "lido STETH Ethereum");
  assert.equal(found("sky", "USDS", "Ethereum"), "sky-lending SUSDS Ethereum");
  assert.equal(found("Compound III", "USDT", "Ethereum"), "compound-v3 USDT Ethereum");
  assert.equal(found("uniswap v3", "ETH-USDC", "Base"), "uniswap-v3 WETH-USDC Base");
  assert.equal(found("aave", "USDC", "optimism"), "aave-v3 USDC OP Mainnet");
  for (const [project, symbol, chain] of [["aave", "NOPE", "Ethereum"], ["nothing", "USDC", "Ethereum"], ["__proto__", "USDC", "Ethereum"], ["aave", "USDC", "Fantom"], ["", "USDC", "Ethereum"]]) assert.equal(found(project, symbol, chain), null, project);
  assert.equal(findPair({ tokens: ["USDC", "WETH"], fee: 0.05, venue: "uniswap", version: "3", chain: "Ethereum" }).note, "0.05%");
  assert.equal(findPair({ tokens: ["USDC", "WETH"], fee: 0.77, venue: null, version: null, chain: "Ethereum" }), null);
});

test("reads the newest listed rate, keeps rewards apart and falls back to the contract", async () => {
  mockFetch({ "yields.llama.fi": () => chart({ tvlUsd: 9, apy: 5, apyBase: 3.4211, apyReward: 1.5789 }) });
  const found = await ask("aave-v3", "USDC", "Ethereum");
  assert.deepEqual([found.supply_apy, found.reward_apy_pct, found.source], [342.11, 1.5789, "DefiLlama"]);
  assert.match(found.answer, /^The supply APY for USDC on Aave v3 \(Ethereum\) is 3\.42%, or 342\.11 basis points, as of .* from DefiLlama\. Reward tokens add 1\.58%\.$/);
  assert.match((await ask("morpho", "USDC", "Ethereum")).answer, /This is its \w*USDC pool, the largest that fits\.$/);
  mock.restoreAll();
  mockFetch({ "yields.llama.fi": () => chart({ apy: 5, apyBase: 5 }, Date.now() - 9 * 86_400_000) });
  await assert.rejects(ask("morpho", "USDC", "Ethereum"), { status: 503 });
});

test("waits longer for a busy list when no contract can answer", async () => {
  let asked = 0;
  mockFetch({ "yields.llama.fi": () => { asked += 1; return asked < 4 ? json({}, 429) : chart({ apy: 4, apyBase: 4 }); } });
  assert.equal((await ask("maple", "USDC", "Ethereum")).supply_apy, 400);
  asked = -9;
  await assert.rejects(ask("maple", "USDC", "Ethereum"), { status: 503 });
  assert.equal(asked, -4);
});

test("answers over HTTP", async () => {
  node({ "0x35ea6a75": reserve(10n ** 25n), "0x95d89b41": text("USDC") });
  const response = await service.fetch(get("/v1/yield?project=aave-v3&symbol=USDC&chain=Base"), openLimits);
  assert.equal((await response.json()).supply_apy, 100.5);
});
