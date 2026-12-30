import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { patience } from "../miners/chain/rpc.js";
import { opening } from "../miners/risk/assess.js";
import service from "../miners/risk/index.js";
import { combine, levelOf, lookAlike, optionsIn, readSigns, riskiest } from "../miners/risk/rules.js";
import { call, get, json, mockFetch, openLimits } from "./helpers.js";

afterEach(() => mock.restoreAll());
patience.pauses = [1];
const rate = (text) => { const { signals, calms } = readSigns(text); return levelOf(combine(signals, calms)); };
const ask = (transaction, question, env = openLimits) => call(service, get(`/v1/risk?${new URLSearchParams({ transaction, ...(question ? { question } : {}) })}`), env).then(({ body }) => body);

test("rates described payments by their signs", () => {
  for (const text of ["Weekly groceries on the usual card", "Subscription renewal of $12 to a known merchant", "Transfer to my sister, no VPN, not a new payee", "Is this wallet sanctioned or a scam?"]) assert.equal(rate(text), "low", text);
  assert.equal(rate("$7,000 to a new beneficiary"), "medium");
  for (const text of ["Three deposits of $9,800, $9,700 and $9,900 on one day", "Pay a fee to release your winnings", "25 purchases in four minutes after declined attempts"]) assert.ok(["high", "critical"].includes(rate(text)), text);
  for (const text of ["Funds came through a mixer", "The recipient is on the OFAC list"]) assert.equal(rate(text), "critical", text);
});

test("keeps the score between 0.05 and 0.98", () => {
  assert.equal(combine([]), 0.05);
  assert.equal(combine(Array(9).fill({ weight: 0.9 })), 0.98);
});

test("spots addresses that only look the same", () => {
  assert.ok(lookAlike([`0xabcd${"1".repeat(32)}beef`, `0xabcd${"2".repeat(32)}beef`]));
  assert.equal(lookAlike([`0xabcd${"1".repeat(32)}beef`, `0xabce${"2".repeat(32)}beef`]), null);
});

test("opens with yes or no only when the question takes one", () => {
  assert.deepEqual([["Is this safe?", "low"], ["Is this safe?", "critical"], ["Is it suspicious?", "high"], ["Is it suspicious?", "medium"], ["What is the risk level?", "high"], ["Is it safe or a scam?", "low"]].map(([question, level]) => opening(question, level)), ["Yes. ", "No. ", "Yes. ", "", "", ""]);
});

const word = (hex) => `0x${hex.replace(/^0x/, "").padStart(64, "0")}`;
const [HASH, SENDER, SPENDER, TOKEN] = [`0x${"ab".repeat(32)}`, `0x${"11".repeat(20)}`, `0x${"22".repeat(20)}`, `0x${"33".repeat(20)}`];
const lists = { "raw.githubusercontent.com": ({ pathname }) => (pathname.endsWith(".json") ? json([`0x${"44".repeat(20)}`]) : new Response(`0x${"55".repeat(20)}\n`)), "sourcify.dev": () => json({}, 404) };
const node = (logs, codes = {}) => async (url, init) => json(JSON.parse(init.body).map(({ id, method, params }) => ({ jsonrpc: "2.0", id, result: {
  eth_getTransactionByHash: { hash: HASH, from: SENDER, to: TOKEN, value: "0x0", gas: "0x5208" }, eth_getTransactionReceipt: { transactionHash: HASH, status: "0x1", blockNumber: "0x10", logs },
  eth_getCode: codes[params[0]] ?? "0x", eth_getTransactionCount: "0x1", eth_call: word("0"),
}[method] })));

test("reads an unlimited approval to a personal wallet as a drainer's", async () => {
  const logs = [{ address: TOKEN, topics: ["0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925", word(SENDER), word(SPENDER)], data: `0x${"f".repeat(64)}` }];
  mockFetch({ ...lists, "ethereum-rpc.publicnode.com": node(logs) });
  const found = await ask(HASH, `What is the risk of ${HASH} on Ethereum?`);
  assert.deepEqual([found.risk_level, found.risk_score, found.chain, found.status], ["critical", 0.85, "Ethereum", "confirmed"]);
  assert.match(found.answer, /^Critical risk, 0\.85 out of 1\. It lets 0x2222.*a personal wallet and not a contract, spend any amount/);
});

test("checks wallets named in words against the lists", async () => {
  mockFetch({ ...lists, "ethereum-rpc.publicnode.com": node([]) });
  const scam = await ask(`Send 1 ETH to 0x${"44".repeat(20)}`, `Is it safe to send 1 ETH to 0x${"44".repeat(20)}?`);
  assert.equal(scam.risk_level, "critical");
  assert.match(scam.answer, /^No\. Critical risk, .*ScamSniffer/);
  assert.equal((await ask(`Is 0x${"55".repeat(20)} sanctioned?`)).risk_score, 0.97);
});

test("uses the model's rating, but never below what the lists show", async () => {
  mockFetch({ ...lists, "ethereum-rpc.publicnode.com": node([]) });
  const AI = { run: async () => ({ response: JSON.stringify({ risk_score: 0.41, signals: ["new payee"], reason: "The payee is new and the amount is moderate." }) }) };
  const found = await ask("Pay $900 to somebody met last week for a used bicycle", "", { ...openLimits, AI });
  assert.deepEqual([found.risk_level, found.risk_score, found.signals], ["medium", 0.41, ["new payee"]]);
  assert.equal((await ask(`Pay $900 to 0x${"55".repeat(20)} for a used bicycle that my neighbour sells`, "", { ...openLimits, AI })).risk_level, "critical");
});

test("says when no chain has the transaction", async () => {
  mockFetch(lists);
  const found = await ask(`0x${"cd".repeat(32)}`);
  assert.deepEqual([found.risk_level, found.status], ["medium", "not_found"]);
});

test("picks the risky payment out of a list", async () => {
  const lines = ["Which one of these is suspicious: a $12 streaming subscription, a transfer to a mixer, or a grocery payment?", "Which of these payments should be blocked? 1) Rent to the usual landlord 2) $900 in gift cards for a man met online 3) A phone bill", "a coffee; three deposits of $9,800 on one day; a bus ticket. Which of them is the problem?"];
  assert.deepEqual(lines.map((line) => riskiest(optionsIn(line))), ["a transfer to a mixer", "$900 in gift cards for a man met online", "three deposits of $9,800 on one day"]);
  for (const line of ["Which chain is this on?", "Is a transfer to a mixer risky?", "Which risk level does $40 to a new payee have?"]) assert.deepEqual(optionsIn(line), [], line);
  const found = await ask(lines[0]);
  assert.match(found.answer, /^A transfer to a mixer is the problem\. (?:High|Critical) risk/);
});
