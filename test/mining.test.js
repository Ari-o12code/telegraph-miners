import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { hashprice, hashpriceAt, parseHeight, subsidyAt } from "../miners/mining/hashprice.js";
import service from "../miners/mining/index.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const HASH = "0".repeat(24) + "ab".repeat(20);
const BLOCK = { id: HASH, height: 800000, difficulty: 53911173001054.59, timestamp: 1690168629, extras: { reward: 638687680 } };
const HOUR = BLOCK.timestamp - (BLOCK.timestamp % 3600);
const trades = { "api.exchange.coinbase.com": () => json([[HOUR, 1, 1, 1, 29000, 1]]) };
const mempool = (block = BLOCK) => ({ ...trades, "mempool.space": (url) => (url.pathname.includes("block-height") ? new Response(HASH) : json(block)) });
const coinbase = [{ vin: [{ is_coinbase: true }], vout: [{ value: 638687680 }, { value: 0 }] }];
const blockstream = { ...trades, "blockstream.info": (url) => (url.pathname.includes("block-height") ? new Response(HASH) : json(url.pathname.endsWith("/txs/0") ? coinbase : BLOCK)) };

test("knows the subsidy across halvings", () => {
  assert.deepEqual([0, 209999, 210000, 630000, 840000].map(subsidyAt), [5e9, 5e9, 25e8, 625e6, 3125e5]);
});

test("works out what 1 PH/s earns in a day", () => {
  // At difficulty 1 a block takes 2^32 hashes, so 1 PH/s finds 86,400e15 / 2^32 blocks a day.
  assert.equal(hashprice(1, 1), 8.64e19 / 4294967296);
  assert.equal(hashprice(715968084, 16104807485529.38).toFixed(2), "894318.07");
});

test("reads heights as people write them", () => {
  for (const text of ["840000", "840,000", "#840000", "block 840000", "Bitcoin block height 840000"]) assert.equal(parseHeight(text), 840000, text);
  for (const text of ["", "-1", "8.4", "latest", "0x10", "123456789", "840000/../x"]) assert.throws(() => parseHeight(text), { status: 400 }, text);
});

test("answers from mempool.space, and from blockstream.info when that fails", async () => {
  mockFetch(mempool());
  const first = await hashpriceAt(800000);
  assert.deepEqual([first.source, first.block_height, first.reward_sats, first.fees_sats], ["mempool.space", 800000, 638687680, 13687680]);
  assert.equal(first.hashprice_sats_per_ph_day, Number(hashprice(638687680, 53911173001054.59).toFixed(6)));
  mock.restoreAll();
  mockFetch(blockstream);
  const second = await hashpriceAt(800000);
  assert.deepEqual([second.source, second.hashprice_sats_per_ph_day], ["blockstream.info", first.hashprice_sats_per_ph_day]);
});

test("won't use an answer about another block or without a reward", async () => {
  for (const block of [{ ...BLOCK, height: 1 }, { ...BLOCK, extras: {} }, { ...BLOCK, difficulty: "x" }]) {
    mockFetch(mempool(block));
    await assert.rejects(hashpriceAt(800000), { status: 503 });
    mock.restoreAll();
  }
});

test("says when a block does not exist yet", async () => {
  mockFetch({ "mempool.space": () => new Response("", { status: 404 }) });
  const { status, body } = await call(service, get("/v1/hashprice?block_height=99999999"));
  assert.deepEqual([status, body.code], [200, "not_found"]);
});

test("asks blockstream.info as well when mempool.space is slow", async () => {
  const never = () => new Promise(() => {});
  mockFetch({ ...blockstream, "mempool.space": never });
  assert.equal((await hashpriceAt(800000, 5)).source, "blockstream.info");
});

test("leads with the figure, its unit and the block", async () => {
  mockFetch(mempool());
  const { body } = await call(service, get("/v1/hashprice?block_height=800000"));
  assert.equal(Object.keys(body)[0], "answer");
  assert.match(body.answer, /^Bitcoin's hashprice at block 800000 \(Mon 24 Jul 2023\) was \d\d\d,\d{3}\.\d\d sats per PH\/s per day, or \$\d+\.\d\d per PH\/s per day/);
});

const said = async (question, block_height = question) => (await call(service, get(`/v1/hashprice?block_height=${encodeURIComponent(block_height)}&question=${encodeURIComponent(question)}`))).body.answer;
const PRICE = hashprice(638687680, BLOCK.difficulty);

test("judges a figure the question states", async () => {
  mockFetch(mempool());
  const near = (PRICE * 1.004).toFixed(0);
  assert.match(await said(`Verify that hashprice at block 800000 was about ${near} sats/PH/day`), /^Yes\. Bitcoin's/);
  assert.match(await said(`Verify that hashprice at block 800,000 was about ${(PRICE * 1.4).toFixed(0)} sats/PH/day`), /^No\. Bitcoin's/);
  assert.match(await said("Was the hashprice at block 800000 above 900k sats per PH/s per day?", "800000"), /^No\. /);
  assert.match(await said("Was hashprice at block 800000 above $50 per PH/s per day?", "800000"), /^Yes\. Bitcoin's hashprice at block 800000 \(.*\) was \$/);
  assert.match(await said(`Is ${hashprice(625000000, BLOCK.difficulty).toFixed(0)} sats per PH/s per day right for block 800000?`, "800000"), /^Yes, for the block subsidy alone/);
});

test("answers in the unit asked for, and for a fleet", async () => {
  mockFetch(mempool());
  assert.match(await said("what does 1 TH/s earn per day in sats at block 800000"), /was 238\.\d\d sats per TH\/s per day/);
  assert.match(await said("hashprice in BTC per PH/s at block 800000"), /was 0\.0023\d+ BTC per PH\/s per day/);
  assert.match(await said("How much would a 5 PH/s fleet earn per day at block 800000?"), /^5 PH\/s would earn 1,19\d,\d{3}\.\d\d sats a day \(\$/);
  assert.match(await said("At block 800000 is mining profitable at 20 J/TH and $0.05/kWh?"), /^Yes, mining is profitable\. At 20 J\/TH, one PH\/s uses 480 kWh a day and breaks even at \$0\.14/);
  assert.match(await said("hashprice at block 800000 without transaction fees"), /per day, or \$[\d.]+ per PH\/s per day.*, without fees\./);
});

test("compares two blocks and reads a day", async () => {
  mockFetch({ ...trades, "mempool.space": (url) => {
    if (url.pathname.includes("/timestamp/")) return json({ height: 800000 });
    const height = Number(url.pathname.split("/").at(-1));
    if (url.pathname.includes("block-height")) return new Response(height === 800000 ? HASH : HASH.replace(/b$/, "c"));
    return json(url.pathname.endsWith("c") ? { ...BLOCK, id: HASH.replace(/b$/, "c"), height: 700000, timestamp: 1631333672, extras: { reward: 650000000 }, difficulty: 18415156832118.24 } : BLOCK);
  } });
  assert.match(await said("Compare hashprice at blocks 700000 and 800000"), /^Bitcoin's hashprice was higher at block 700000: .* a change of -6\d\.\d\d%/);
  assert.match(await said("hashprice on 24 July 2023"), /^Bitcoin's hashprice at block 800000/);
});
