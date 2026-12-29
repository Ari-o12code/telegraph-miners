import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { hashprice, hashpriceAt, parseHeight, subsidyAt } from "../miners/mining/hashprice.js";
import service from "../miners/mining/index.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const HASH = "0".repeat(24) + "ab".repeat(20);
const BLOCK = { id: HASH, height: 800000, difficulty: 53911173001054.59, timestamp: 1690168629, extras: { reward: 638687680 } };
const mempool = (block = BLOCK) => ({ "mempool.space": (url) => (url.pathname.includes("block-height") ? new Response(HASH) : json(block)) });
const coinbase = [{ vin: [{ is_coinbase: true }], vout: [{ value: 638687680 }, { value: 0 }] }];
const blockstream = { "blockstream.info": (url) => (url.pathname.includes("block-height") ? new Response(HASH) : json(url.pathname.endsWith("/txs/0") ? coinbase : BLOCK)) };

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
  assert.match(body.answer, /^Bitcoin's hashprice at block 800000 is \d+\.\d\d sats per PH\/s per day\./);
});
