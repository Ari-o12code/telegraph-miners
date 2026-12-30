import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { claimed, match, verifyTransfer } from "../miners/transfers/verify.js";
import { tronAddress } from "../miners/transfers/moves.js";
import { json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const [ANN, BEN, EVE] = ["a1", "b2", "e5"].map((pair) => `0x${pair.repeat(20)}`);
const HASH = `0x${"4c".repeat(32)}`;
const USDT = "0xdac17f958d2ee523a2206206994597c13d831ec7";
const word = (hex) => `0x${hex.replace(/^0x/, "").padStart(64, "0")}`;

// One node that knows a single transaction on Ethereum.
function node({ status = "0x1", token = USDT, symbol = "USDT" } = {}) {
  const answers = {
    eth_getTransactionByHash: { hash: HASH, from: ANN, to: token, value: "0x0", input: "0xa9059cbb" },
    eth_getTransactionReceipt: { status, blockNumber: "0x64", logs: status === "0x1" ? [{ address: token, topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", word(ANN), word(BEN)], data: word((1500n * 10n ** 6n).toString(16)) }] : [] },
    eth_blockNumber: "0xc8", eth_getBlockByNumber: { timestamp: "0x6777f000" },
  };
  mock.method(globalThis, "fetch", async (url, init) => {
    if (!/^https:\/\/(?:ethereum-rpc\.publicnode|eth\.drpc)/.test(String(url))) throw new TypeError("connection failed");
    return json(JSON.parse(init.body).map(({ id, method, params }) => ({ id, result: method === "eth_call" ? (params[0].data === "0x313ce567" ? word("6") : word(Buffer.from(symbol).toString("hex").padEnd(64, "0"))) : answers[method] })));
  });
}

test("transfers: reads what a request claims", () => {
  const claim = claimed(`Did 1.5k USDT go from ${ANN} to ${BEN} in ${HASH}?`, HASH);
  assert.deepEqual([claim.value, claim.token, claim.from.address, claim.to.address], [1500, "USDT", ANN, BEN]);
  assert.deepEqual([claimed("50,000 sats to bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh").value, claimed("send 2 ether").token], [0.0005, "ETH"]);
});

test("transfers: confirms a transfer that fits and names each thing that doesn't", async () => {
  node();
  const good = await verifyTransfer({ transfer: HASH, question: `Did ${ANN} send 1,500 USDT to ${BEN} on Ethereum in ${HASH}?` });
  assert.deepEqual([good.verified, good.status, good.amount, good.token, good.confirmations], [true, "confirmed", 1500, "USDT", 101]);
  assert.match(good.answer, /^Yes, the transfer is confirmed: 1,500 USDT/);
  const short = await verifyTransfer({ transfer: HASH, question: `Did ${HASH} send 2,000 USDT to ${EVE} on Ethereum?` });
  assert.equal(short.verified, false);
  assert.match(short.answer, /^No, the transfer doesn't match: the amount is 1,500 USDT, not 2,000, and the recipient is 0xb2/);
});

test("transfers: a failed one moved nothing, and a copied symbol is called fake", async () => {
  node({ status: "0x0" });
  const failed = await verifyTransfer({ transfer: `${HASH} on Ethereum` });
  assert.deepEqual([failed.verified, failed.status], [false, "failed"]);
  mock.restoreAll();
  node({ token: `0x${"9f".repeat(20)}` });
  const fake = await verifyTransfer({ transfer: `${HASH} on Ethereum`, question: "Did I get 1500 USDT?" });
  assert.equal(fake.verified, false);
  assert.match(fake.answer, /not the genuine one/);
});

test("transfers: without a hash it says what is missing", async () => {
  mockFetch({});
  assert.match((await verifyTransfer({ transfer: `They sent 5000 USDT to ${BEN}. Did it arrive?` })).answer, /^I can't confirm that transfer without its transaction hash: 5,000 USDT/);
  assert.match((await verifyTransfer({ transfer: "Can a confirmed crypto transfer be reversed?" })).answer, /can't be reversed/);
  await assert.rejects(verifyTransfer({ transfer: "hello" }), { code: "bad_input" });
});

test("transfers: Bitcoin change goes last, and Tron addresses are written its way", async () => {
  const found = { moves: [{ from: "a", to: "a", amount: "9", token: "BTC", change: true }, { from: "a", to: "b", amount: "1", token: "BTC" }] };
  assert.equal(match(found, { value: null, token: null, to: null, from: null, any: null }).best.to, "b");
  assert.equal(await tronAddress("a614f803b6fd780986a42c78ec9c7f77e6ded13c"), "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t");
});
