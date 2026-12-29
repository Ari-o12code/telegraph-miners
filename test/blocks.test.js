import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import service from "../miners/blocks/index.js";
import { accountAt, readChain, readHeight, verdict } from "../miners/blocks/state.js";
import { patience } from "../miners/chain/rpc.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
patience.pauses = [1];
const WHO = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";
const answer = (wei, count, number = 21_000_000) => ({ eth_getBalance: `0x${wei.toString(16)}`, eth_getTransactionCount: `0x${count.toString(16)}`, eth_getBlockByNumber: number === null ? null : { number: `0x${number.toString(16)}`, timestamp: "0x67174337" } });
const node = (results) => async (url, init) => {
  const body = JSON.parse(init.body);
  const one = ({ id, method }) => ({ jsonrpc: "2.0", id, result: results[method] });
  return json(Array.isArray(body) ? body.map(one) : one(body));
};
const down = () => json({}, 429);

test("reads the block, chain and metric however they are written", () => {
  const cases = [["21000000", "", "0x1406f40"], ["21,000,000", "", "0x1406f40"], ["#21000000", "", "0x1406f40"], ["0x1406f40", "", "0x1406f40"], ["block 21000000", "", "0x1406f40"], ["latest", "", "latest"], ["the finalized block", "", "finalized"], ["not given", `Balance of ${WHO} at block 21,000,000?`, "0x1406f40"], ["0", "", "0x0"]];
  for (const [block, question, height] of cases) assert.equal(readHeight(block, question), height, block);
  assert.throws(() => readHeight("soon", ""), { status: 400 });
  assert.equal(readChain(undefined, "on Polygon at block 5").name, "Polygon");
  assert.equal(readChain("arbitrum one").name, "Arbitrum One");
  assert.equal(readChain(undefined, "").name, "Ethereum");
});

test("gives the balance in Gwei and the nonce at that block", async () => {
  mockFetch({ "gateway.tenderly.co": node(answer(1146641417679066653164n, 1405)) });
  const found = await accountAt({ address: WHO, block: "21000000" });
  assert.deepEqual([found.balance_gwei, found.tx_count, found.block, found.chain, found.balance_gwei_exact], [1146641417679.0667, 1405, "21000000", "ethereum", "1146641417679.066653164"]);
  assert.match(found.answer, /^0xd8da.* held 1146641417679\.066653164 Gwei, which is 1146\.641417679066653164 ETH, at Ethereum block 21000000 /);
  const counted = await accountAt({ address: "the wallet", block: "21000000", question: `How many transactions had ${WHO} sent by block 21000000?` });
  assert.match(counted.answer, /had a transaction count \(nonce\) of 1405/);
});

test("asks another node before saying zero, and a single-call node when the rest are busy", async () => {
  mockFetch({ "gateway.tenderly.co": node(answer(0n, 0, 60_000_000)), "polygon.drpc.org": node(answer(5n * 10n ** 18n, 2, 60_000_000)) });
  assert.equal((await accountAt({ address: WHO, block: "60000000", chain: "polygon" })).balance_gwei, 5e9);
  mock.restoreAll();
  mockFetch({ "gateway.tenderly.co": down, "polygon.drpc.org": down, "rpc-mainnet.matic.quiknode.pro": down, "polygon-mainnet.gateway.tatum.io": node(answer(10n ** 18n, 1, 60_000_000)) });
  assert.equal((await accountAt({ address: WHO, block: "60000000", chain: "polygon" })).source, "polygon-mainnet.gateway.tatum.io");
});

test("says when a block hasn't come yet or is too old to read", async () => {
  mockFetch({ "gateway.tenderly.co": node(answer(1n, 1, null)) });
  await assert.rejects(accountAt({ address: WHO, block: "99999999" }), { status: 404 });
  await assert.rejects(accountAt({ address: WHO, block: "1000", chain: "arbitrum" }), { status: 422 });
});

test("answers yes or no first when the question states a figure", () => {
  const eth = (value, count = 10) => ({ gwei: value * 1e9, count });
  assert.equal(verdict("Did it hold more than 1,000 ETH at block 5?", "balance", eth(1146.64)), "Yes. ");
  assert.equal(verdict("Was the balance 1146.64 ETH?", "balance", eth(1146.641)), "Yes. ");
  assert.equal(verdict("Verify that it held 900 ETH", "balance", eth(1146.641)), "No. ");
  assert.equal(verdict("Is it under 2 million gwei?", "balance", eth(0.001)), "Yes. ");
  assert.equal(verdict("Had it sent at least 10 transactions?", "tx_count", eth(1)), "Yes. ");
  assert.equal(verdict("Was its nonce equal to 12?", "tx_count", eth(1)), "No. ");
  assert.equal(verdict("What was the ETH balance at block 21000000?", "balance", eth(1)), "");
});

test("answers over HTTP", async () => {
  mockFetch({ "gateway.tenderly.co": node(answer(10n ** 18n, 3)) });
  const { status, body } = await call(service, get(`/v1/account?address=${WHO}&block=21000000&metric=tx_count`));
  assert.deepEqual([status, body.tx_count, body.balance_gwei], [200, 3, 1e9]);
});

test("says a block isn't there yet when the archive nodes only fail", async () => {
  const latest = async (url, init) => json(JSON.parse(init.body).map(({ id }) => ({ jsonrpc: "2.0", id, result: { number: "0x197fa00", timestamp: "0x67174337" } })));
  mockFetch({ "ethereum-rpc.publicnode.com": latest });
  await assert.rejects(accountAt({ address: WHO, block: "99999999" }), { status: 404, message: /has no block 99999999 yet/ });
});
