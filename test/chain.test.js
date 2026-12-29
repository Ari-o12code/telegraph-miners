import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { hasGoodChecksum } from "../miners/chain/address.js";
import { CHAINS, parseChain } from "../miners/chain/chains.js";
import service from "../miners/chain/index.js";
import { keccak256, nameHash } from "../miners/chain/keccak.js";
import { gasPrice, lookUpTransaction, readSymbol, walletBalance } from "../miners/chain/reads.js";
import { inUnits, read } from "../miners/chain/rpc.js";
import { call, get, json } from "./helpers.js";

afterEach(() => mock.restoreAll());
const WALLET = `0x${"1a".repeat(20)}`;
const TX = `0x${"ab".repeat(32)}`;
const USDC = CHAINS.ethereum.tokens.USDC;
const word = (value) => `0x${BigInt(value).toString(16).padStart(64, "0")}`;
const string = (text) => `0x${"20".padStart(64, "0")}${text.length.toString(16).padStart(64, "0")}${Buffer.from(text).toString("hex").padEnd(64, "0")}`;
const BLOCK = { number: "0x1406f40", timestamp: "0x694a0000", baseFeePerGas: "0x3b9aca00" };

// Answer JSON-RPC batches. answers maps a method, or a method and call data prefix, to a result.
function node(...hosts) {
  const calls = [];
  mock.method(globalThis, "fetch", async (input, init) => {
    const { hostname, pathname } = new URL(input);
    const answers = hosts.find(([host]) => hostname === host)?.[1];
    calls.push(hostname);
    if (!answers) throw new TypeError("connection failed");
    if (init.method !== "POST") return answers(pathname);
    return json(JSON.parse(init.body).map(({ id, method, params }) => {
      const key = method === "eth_call" ? params[0].data.slice(0, 10) : method;
      const result = method === "eth_getBlockByNumber" ? BLOCK : answers[key];
      return result === undefined ? { id, error: { code: -32000, message: "secret detail" } } : { id, result };
    }).reverse());
  });
  return calls;
}
const FIRST = CHAINS.ethereum.hosts[0];
const SECOND = CHAINS.ethereum.hosts[1];
const wallet = (params) => walletBalance({ address: WALLET, chain: "ethereum", ...params });

test("hashes as Ethereum does", () => {
  const hex = (text) => Buffer.from(keccak256(new TextEncoder().encode(text))).toString("hex");
  assert.equal(hex(""), "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
  assert.equal(hex("abc"), "4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45");
  assert.equal(nameHash("eth"), "93cdeb708b7545dc668eb9280176169d1c33cfd8ed6f04690a0bcc88a93fc4ae");
  assert.equal(hasGoodChecksum("0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed"), true);
  assert.equal(hasGoodChecksum("0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD"), false);
});

test("writes exact amounts", () => {
  assert.deepEqual([[1n, 18], [10n ** 18n, 18], [1234500n, 6], [0n, 18], [7n, 0]].map(([amount, decimals]) => inUnits(amount, decimals)), ["0.000000000000000001", "1", "1.2345", "0", "7"]);
});

test("knows its chains and refuses others", () => {
  assert.deepEqual(["Ethereum", "mainnet", "Arbitrum One", "BNB Chain", "Polygon network", "8453"].map((name) => parseChain(name).id), [1, 1, 42161, 56, 137, 8453]);
  for (const name of ["solana", "bitcoin", "constructor", "ethereum classic"]) assert.throws(() => parseChain(name), { status: 422 }, name);
});

test("reads a coin balance, and moves to the second node when the first fails", async () => {
  node([FIRST, { eth_getBalance: "0x1bc16d674ec80000" }]);
  const { balance, token_symbol, block_number, answer } = await wallet();
  assert.deepEqual([balance, token_symbol, block_number], [2, "ETH", 21000000]);
  assert.match(answer, /^2 ETH\./);
  mock.restoreAll();
  const calls = node([FIRST, {}], [SECOND, { eth_getBalance: "0x0" }]);
  assert.equal((await wallet()).balance, 0);
  assert.deepEqual(calls, [FIRST, SECOND]);
});

test("asks the second node as well when the first is slow, in batches of three at most", async () => {
  const sizes = [];
  mock.method(globalThis, "fetch", async (input, init) => {
    const sent = JSON.parse(init.body);
    if (new URL(input).hostname === FIRST) return new Promise((resolve) => setTimeout(() => resolve(json({ error: "limited" }, 429)), 60));
    sizes.push(sent.length);
    return json(sent.map(({ id, params }) => ({ id, result: params[0] })));
  });
  const calls = ["a", "b", "c", "d"].map((name) => ["eth_call", [name]]);
  const { got, node: from } = await read(CHAINS.ethereum, calls, (got) => ({ got }), 10);
  assert.deepEqual([got, from, sizes], [["a", "b", "c", "d"], SECOND, [3, 1]]);
  mock.restoreAll();
  node([SECOND, {}]);
  await assert.rejects(read(CHAINS.ethereum, calls, (got) => ({ got }), 10), { status: 503 });
});

test("reads a token by symbol or address, and checks the contract's own name", async () => {
  const token = { "0x70a08231": word(1_500_000), "0x313ce567": word(6), "0x95d89b41": string("USDC") };
  node([FIRST, token]);
  for (const name of ["USDC", "usdc", USDC]) assert.deepEqual([(await wallet({ token: name })).balance, (await wallet({ token: name })).token_symbol], [1.5, "USDC"]);
  mock.restoreAll();
  node([FIRST, { ...token, "0x95d89b41": string("EVIL") }]);
  await assert.rejects(wallet({ token: "USDC" }), { status: 503 });
  mock.restoreAll();
  node([FIRST, { "0x70a08231": "0x", "0x313ce567": "0x", "0x95d89b41": "0x" }]);
  await assert.rejects(wallet({ token: WALLET }), { status: 404 });
  await assert.rejects(wallet({ token: "MYSTERY" }), { status: 422 });
  assert.equal(readSymbol(`0x${Buffer.from("MKR").toString("hex").padEnd(64, "0")}`), "MKR");
  assert.equal(readSymbol(`0x${"f".repeat(64)}`), null);
});

test("resolves ENS names and refuses bad addresses", async () => {
  node([FIRST, { "0x0178b8bf": word(`0x${"2b".repeat(20)}`), "0x3b3b57de": word(WALLET), eth_getBalance: "0xde0b6b3a7640000" }]);
  const { address, ens_name, balance } = await wallet({ address: "Example.eth" });
  assert.deepEqual([address, ens_name, balance], [WALLET, "example.eth", 1]);
  mock.restoreAll();
  node([FIRST, { "0x0178b8bf": word(0) }]);
  await assert.rejects(wallet({ address: "nobody.eth" }), { status: 404 });
  for (const address of ["0x123", "exam ple.eth", "еxample.eth"]) await assert.rejects(wallet({ address }), { status: 400 }, address);
  node([FIRST, { eth_getBalance: "0x1" }]);
  assert.match((await wallet({ address: "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD" })).answer, /checksum/);
});

const tx = { hash: TX, from: WALLET, to: USDC, value: "0xde0b6b3a7640000", blockNumber: "0x10" };
const receipt = { transactionHash: TX, status: "0x1", blockNumber: "0x10", gasUsed: "0x5208", contractAddress: null };
const look = () => lookUpTransaction({ tx_hash: TX, chain: "ethereum" });

test("tells confirmed, reverted and pending transactions apart", async () => {
  const cases = [[receipt, "confirmed", 16], [{ ...receipt, status: "0x0" }, "reverted", 16]];
  for (const [answer, status, block] of cases) {
    node([FIRST, { eth_getTransactionByHash: tx, eth_getTransactionReceipt: answer }]);
    const found = await look();
    assert.deepEqual([found.status, found.block_number, found.value_eth], [status, block, 1]);
    mock.restoreAll();
  }
  node([FIRST, { eth_getTransactionByHash: { ...tx, blockNumber: null }, eth_getTransactionReceipt: null }]);
  assert.deepEqual([(await look()).status, (await look()).block_number], ["pending", null]);
});

test("reads old receipts that carry no status only when gas was left over", async () => {
  const { status, ...old } = receipt;
  node([FIRST, { eth_getTransactionByHash: { ...tx, gas: "0x5209" }, eth_getTransactionReceipt: old }]);
  assert.equal((await look()).status, "confirmed");
  mock.restoreAll();
  node([FIRST, { eth_getTransactionByHash: { ...tx, gas: "0x5208" }, eth_getTransactionReceipt: old }]);
  await assert.rejects(look(), { status: 503 });
});

test("says how many nodes have no such transaction", async () => {
  const none = { eth_getTransactionByHash: null, eth_getTransactionReceipt: null };
  node([FIRST, none], [SECOND, none]);
  assert.equal((await look()).status, "not_found");
  mock.restoreAll();
  node([FIRST, none]);
  assert.match((await look()).answer, /One Ethereum node has no transaction .* the other didn't answer/);
  mock.restoreAll();
  node();
  await assert.rejects(look(), { status: 503 });
  mock.restoreAll();
  node([FIRST, none], [SECOND, { eth_getTransactionByHash: tx, eth_getTransactionReceipt: receipt }]);
  assert.equal((await look()).status, "confirmed");
  mock.restoreAll();
  node([FIRST, { eth_getTransactionByHash: { ...tx, hash: `0x${"cd".repeat(32)}` }, eth_getTransactionReceipt: null }]);
  await assert.rejects(look(), { status: 503 });
});

test("reads the gas price in gwei", async () => {
  node([FIRST, { eth_gasPrice: "0x59682f00" }]);
  const { gas_price_gwei, base_fee_gwei, transfer_fee } = await gasPrice({ chain: "ethereum" });
  assert.deepEqual([gas_price_gwei, base_fee_gwei, transfer_fee], [1.5, 1, 0.0000315]);
});

test("answers over HTTP without passing on a node's words", async () => {
  node([FIRST, {}], [SECOND, {}]);
  const { status, body } = await call(service, get(`/v1/balance?address=${WALLET}&chain=ethereum`));
  assert.equal(status, 503);
  assert.doesNotMatch(JSON.stringify(body), /secret detail/);
});
