import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { keccak256 } from "../miners/chain/keccak.js";
import service from "../miners/lending/index.js";
import { parseProject, supplyYield, yearly } from "../miners/lending/yields.js";
import { get, json, openLimits } from "./helpers.js";

afterEach(() => mock.restoreAll());
const word = (value) => BigInt(value).toString(16).padStart(64, "0");
const text = (value) => `0x${word(32)}${word(value.length)}${Buffer.from(value).toString("hex").padEnd(64, "0")}`;
const BLOCK = { number: "0x10", timestamp: "0x6950f000", baseFeePerGas: "0x1" };
const selector = (name) => `0x${Buffer.from(keccak256(new TextEncoder().encode(name))).toString("hex").slice(0, 8)}`;

// Answer each call in a batch by its method and selector.
const node = (answers) => mock.method(globalThis, "fetch", async (url, { body }) => json(JSON.parse(body).map(({ id, method, params }) => ({ id, result: method === "eth_getBlockByNumber" ? BLOCK : answers[params[0].data.slice(0, 10)] }))));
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
  assert.match(found.answer, /^512\.71 basis points \(5\.13%\)/);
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

test("answers over HTTP", async () => {
  node({ "0x35ea6a75": reserve(10n ** 25n), "0x95d89b41": text("USDC") });
  const response = await service.fetch(get("/v1/yield?project=aave-v3&symbol=USDC&chain=Base"), openLimits);
  assert.equal((await response.json()).supply_apy, 100.5);
});
