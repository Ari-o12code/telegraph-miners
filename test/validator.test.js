import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { validatorBalance } from "../miners/validator/beacon.js";
import service from "../miners/validator/index.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());

test("reads a validator's effective balance in gwei", async () => {
  const beacon = "ethereum-beacon-api.publicnode.com";
  const answer = (index) => json({ data: { index, balance: "32001234567", status: "active_ongoing", validator: { effective_balance: "32000000000", slashed: false } } });
  mockFetch({ [beacon]: ({ pathname: path }) => (path.endsWith("/1000") ? answer("1000") : path.endsWith("/1001") ? answer("7") : new Response("", { status: 404 })) });
  const found = await validatorBalance({ validator_index: "1,000" });
  assert.deepEqual([found.effective_balance, found.effective_balance_eth, found.unit], [32000000000, 32, "gwei"]);
  await assert.rejects(validatorBalance({ validator_index: "1001" }), { status: 503 });
  await assert.rejects(validatorBalance({ validator_index: "9999999999" }), { status: 404 });
  for (const text of ["-1", "head", "1/../2", "1.5"]) await assert.rejects(validatorBalance({ validator_index: text }), { status: 400 }, text);
});

test("says when a validator began and ended, and whether it still earns", async () => {
  const records = {
    active: { index: "5", status: "active_ongoing", validator: { effective_balance: "32000000000", slashed: false, activation_epoch: "0", exit_epoch: "18446744073709551615", withdrawable_epoch: "18446744073709551615" } },
    gone: { index: "6", balance: "0", status: "withdrawal_done", validator: { effective_balance: "0", slashed: false, activation_epoch: "100", exit_epoch: "200000", withdrawable_epoch: "200256" } },
  };
  mockFetch({ "ethereum-beacon-api.publicnode.com": ({ pathname: path }) => json({ data: path.endsWith("/6") ? records.gone : { ...records.active, balance: path.includes("/head/") ? "32010020000" : "32010000000" } }) });
  assert.match((await validatorBalance({ validator_index: "5" })).answer, /It became active at epoch 0 \(2020-12-01\)\. Its full balance is 32\.01 ETH\. Its balance has grown by 20,000 gwei since that state, so it is attesting/);
  const gone = await validatorBalance({ validator_index: "6" });
  assert.deepEqual([gone.exit_epoch, gone.effective_balance], [200000, 0]);
  assert.match(gone.answer, /^0 gwei\. .*and exited at epoch 200000 \(2023-05-09\)\. Its stake could be withdrawn from epoch 200256 .*not a penalty/);
});

test("answers over HTTP", async () => {
  mockFetch({ "ethereum-beacon-api.publicnode.com": () => new Response("", { status: 404 }) });
  const { status, body } = await call(service, get("/v1/validator?validator_index=9999999999"));
  assert.deepEqual([status, body.code], [200, "not_found"]);
});
