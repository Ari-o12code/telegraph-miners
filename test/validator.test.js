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

test("answers over HTTP", async () => {
  mockFetch({ "ethereum-beacon-api.publicnode.com": () => new Response("", { status: 404 }) });
  const { status, body } = await call(service, get("/v1/validator?validator_index=9999999999"));
  assert.deepEqual([status, body.code], [404, "not_found"]);
});
