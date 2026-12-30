import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { bytesApart, chainsIn, compareState } from "../miners/state/compare.js";
import { json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const PLACE = `0x${"7c".repeat(20)}`;
const word = (hex) => `0x${hex.padStart(64, "0")}`;

// Nodes for two chains, each with its own code at the address.
function nodes(codes) {
  mock.method(globalThis, "fetch", async (url, init) => {
    const host = new URL(url).hostname;
    const chain = host.startsWith("ethereum-rpc") ? "ethereum" : host.startsWith("base-rpc") ? "base" : null;
    if (!chain) throw new TypeError("connection failed");
    const calls = JSON.parse(init.body);
    const known = { eth_getCode: codes[chain], eth_getTransactionCount: "0x5", eth_getBalance: "0xde0b6b3a7640000", eth_getStorageAt: word("0"), eth_getTransactionReceipt: chain === "base" ? { status: "0x1", blockNumber: "0x10" } : null, eth_blockNumber: "0x20" };
    return json(calls.map(({ id, method, params }) => ({ id, result: Object.hasOwn(known, method) ? known[method] : params[0].data === "0x313ce567" ? word("6") : params[0].data === "0x18160ddd" ? word("5f5e100") : word("0") })));
  });
}
const code = `0x${"60".repeat(1000)}`;

test("state: reads the chains that are named", () => {
  assert.deepEqual(chainsIn("Compare Ethereum, Base, Arbitrum One and Optimism"), ["ethereum", "base", "arbitrum", "optimism"]);
  assert.deepEqual(chainsIn("chain ID 137 and eip155:56"), ["polygon", "bsc"]);
  assert.deepEqual([chainsIn("chain ids: 1, 8453 and 137"), chainsIn("1, 56")], [["ethereum", "base", "polygon"], ["ethereum", "bsc"]]);
  assert.deepEqual([bytesApart("0x6001", "0x6002"), bytesApart("0x60", "0x6002")], [1, null]);
});

test("state: the same code, deployment settings, other code and no code", async () => {
  const ask = (question) => compareState({ reference: PLACE, chains: "Ethereum, Base", question });
  nodes({ ethereum: code, base: code });
  const same = await ask("Is it identical on both chains?");
  assert.deepEqual([same.consistent, same.status, same.chains], [true, "deployed_identically", ["Ethereum", "Base"]]);
  assert.match(same.answer, /^Yes\. The same code is deployed/);
  mock.restoreAll();
  nodes({ ethereum: code, base: `${code.slice(0, -40)}${"01".repeat(20)}` });
  assert.deepEqual([(await ask("")).status, (await ask("")).consistent], ["same_contract", true]);
  mock.restoreAll();
  nodes({ ethereum: code, base: `0x${"61".repeat(900)}` });
  assert.deepEqual([(await ask("")).status, (await ask("")).consistent], ["deployed_differently", false]);
  mock.restoreAll();
  nodes({ ethereum: code, base: "0x" });
  assert.match((await ask("Is it deployed on both?")).answer, /^No\. .*no contract at that address on Base/);
});

test("state: finds the chain that holds a transaction, and answers general questions", async () => {
  nodes({});
  const found = await compareState({ reference: `0x${"ab".repeat(32)}`, chains: "Ethereum, Base" });
  assert.match(found.summary, /succeeded on Base in block 16, with 17 confirmations.*Ethereum has no transaction/);
  mock.restoreAll();
  mockFetch({});
  assert.match((await compareState({ reference: "What does CREATE2 do for contract addresses across chains?" })).answer, /same salt/);
  await assert.rejects(compareState({ reference: "hello" }), { code: "bad_input" });
});
