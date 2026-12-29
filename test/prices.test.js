import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { isStale } from "../lib/feeds.js";
import { patience } from "../miners/chain/rpc.js";
import prices from "../miners/prices/index.js";
import { money, parseSymbol, price } from "../miners/prices/price.js";
import reserves from "../miners/reserves/index.js";
import { ASSETS, parseAsset, reserve } from "../miners/reserves/reserve.js";
import { call, get, json } from "./helpers.js";

patience.pauses = [1, 1];
afterEach(() => mock.restoreAll());
const word = (value) => BigInt(value).toString(16).padStart(64, "0");
const seconds = () => Math.floor(Date.now() / 1000);

// A node that answers for one feed. seen collects the hosts asked.
const node = ({ value, decimals = 8, age = 5, down = [] }, seen = []) => mock.method(globalThis, "fetch", async (url, { body }) => {
  const host = new URL(url).hostname;
  seen.push(host);
  if (down.some((part) => host.includes(part))) return json({}, 500);
  return json(JSON.parse(body).map(({ id, method, params }) => ({
    id, result: method === "eth_getBlockByNumber" ? { number: "0x10", timestamp: "0x6950f000" } : params[0].data === "0x313ce567" ? `0x${word(decimals)}` : `0x${[1, value, 1, seconds() - age, 1].map(word).join("")}`,
  })));
});

test("reads a coin from many ways of asking", () => {
  const wanted = { BTC: ["BTC", "bitcoin", "Bitcoin (BTC)", "BTCUSDT", "btc/usd", "What is BTC worth?"], ETH: ["ETH-USD", "price of ethereum in dollars", "weth"], NEAR: ["What is NEAR trading at right now?"], USDC: ["USDC", "USDC/USD", "usd coin"], LINK: ["the price of chainlink", "$LINK"], POL: ["Polygon"] };
  for (const [symbol, texts] of Object.entries(wanted)) for (const text of texts) assert.equal(parseSymbol(text), symbol, text);
  for (const text of ["usd", "kaspa", "the weather", "__proto__", "constructor"]) assert.throws(() => parseSymbol(text), { status: 422 }, text);
});

test("gives a price with its time and source", async () => {
  node({ value: 4853021744355 });
  const found = await price({ symbol: "BTC" });
  assert.equal(found.price_usd, 48530.21744355);
  assert.match(found.answer, /^1 BTC is \$48,530\.22\. That is Chainlink's BTC\/USD price on Polygon, last updated \d{4}-\d\d-\d\d \d\d:\d\d UTC\.$/);
  assert.deepEqual([money("0.0000030941369"), money("1.5"), money("462.097")], ["$0.0000030941", "$1.5000", "$462.10"]);
});

test("moves to the next chain when a feed is down, and refuses a stale or odd one", async () => {
  const seen = [];
  node({ value: 100000000, down: ["polygon"] }, seen);
  assert.notEqual((await price({ symbol: "BTC" })).network, "Polygon");
  mock.restoreAll();
  node({ value: 100000000, age: 10 * 86_400 });
  await assert.rejects(price({ symbol: "BTC" }), { status: 503 });
  mock.restoreAll();
  node({ value: 100000000, decimals: 6 });
  await assert.rejects(price({ symbol: "BTC" }), { status: 503 });
  mock.restoreAll();
  node({ value: 0 });
  await assert.rejects(price({ symbol: "BTC" }), { status: 503 });
  assert.equal(isStale(Date.now() - 86_400_000, 86_400), false);
  assert.equal(isStale(Date.now() - 2 * 86_400_000, 86_400), true);
});

test("finds a reserve feed by symbol, name or contract", () => {
  const wanted = { WBTC: ["WBTC", "wrapped bitcoin", "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599"], stETH: ["Lido Staked Ether", "proof of reserve of stETH"], TUSD: ["What backs TUSD?"], "BTC.b": ["BTC.b"] };
  for (const [asset, texts] of Object.entries(wanted)) for (const text of texts) assert.equal(parseAsset(text).asset, asset, text);
  assert.deepEqual([parseAsset("USDC").asset, parseAsset("USDC").insteadOf], ["USDC.e", "USDC"]);
  assert.throws(() => parseAsset("PAXG"), { status: 422 });
  assert.throws(() => parseAsset("0x2260FAC5E5542a77"), { status: 400 });
  assert.throws(() => parseAsset(`0x${"1".repeat(40)}`), { status: 422 });
  const names = ASSETS.flatMap(({ names: all }) => [...new Set(all)]);
  assert.equal(new Set(names).size, names.length, "two assets share a name");
  for (const { proxy } of ASSETS) assert.match(proxy, /^0x[0-9a-f]{40}$/);
});

test("gives a reserve in whole and micro units", async () => {
  node({ value: 11749924841613 });
  const found = await reserve({ asset: "WBTC" });
  assert.deepEqual([found.attested_reserve, found.asset, found.block], [117499248416, "WBTC", 16]);
  assert.match(found.answer, /^The attested reserve behind WBTC \(Wrapped Bitcoin\) is 117,499\.24841613 BTC, or 117499248416 micro-units\./);
  mock.restoreAll();
  node({ value: 12991250106371, decimals: 6 });
  assert.match((await reserve({ asset: "USDC" })).answer, /covers only USDC\.e, the copy bridged to Avalanche\. USDC itself has no feed/);
});

test("both services answer, and tell a refusal", async () => {
  node({ value: 100000000 });
  assert.equal((await call(prices, get("/v1/price?symbol=USDT"))).body.price_usd, 1);
  assert.equal((await call(reserves, get("/v1/reserve?asset=WBTC"))).body.asset, "WBTC");
  assert.equal((await call(prices, get("/v1/price?symbol=zzz&question=price%20of%20bitcoin"))).body.symbol, "BTC");
  assert.deepEqual((({ status, body }) => [status, body.code])(await call(reserves, get("/v1/reserve?asset=PAXG"))), [200, "not_covered"]);
});
