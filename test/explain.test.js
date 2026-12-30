import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { wantsReasoning } from "../lib/explain.js";
import { notCovered } from "../lib/errors.js";
import { createService } from "../lib/service.js";
import { call, get, openLimits } from "./helpers.js";

const says = (answer) => ({ run: mock.fn(async () => ({ response: JSON.stringify({ answer }) })) });
const service = createService({ about: { service: "t", paths: [], sources: [] }, tellsRefusals: true, explains: "tokens", routes: { "/v1/a": { params: { token: { required: true } }, reads: "token", handle: async ({ token }) => { if (token !== "UNI") throw notCovered("I don't know that token."); return { value: 7, answer: "It is 7." }; } } } });
const LONG = "The two differ in who holds the coins behind them, a company in one case and a group of signers in the other.";

test("tells a reasoning question from a lookup", () => {
  assert.deepEqual(["Why did it fall?", "What is the difference between A and B?", "How does staking work?", "What does a zero balance imply?", "How many are burned, and are they still counted?"].map(wantsReasoning), [true, true, true, true, true]);
  assert.deepEqual(["What is the total supply of UNI?", "How many validators are active?", "What is the storm risk in Accra?", "How much does it hold?", undefined].map(wantsReasoning), [false, false, false, false, false]);
});

test("leads with the reasoning and keeps the figure", async () => {
  const { body } = await call(service, get("/v1/a?token=UNI&question=Why%20does%20it%20matter%3F"), { ...openLimits, AI: says(LONG) });
  assert.deepEqual([body.value, body.answer], [7, `${LONG} It is 7.`]);
});

test("reads an answer that came in plain sentences, with line breaks or with a stray quote, and nothing cut short", async () => {
  const replies = [LONG, `{"answer": "${LONG.replace(", ", ",\n")}"}`, `{"answer": "The "two" ${LONG.slice(4)}"}`, `{"answer": "${LONG}", "sure": tr`];
  const leads = [];
  for (const response of replies) leads.push((await call(service, get("/v1/a?token=UNI&question=Why%20does%20it%20matter%3F"), { ...openLimits, AI: { run: async () => ({ response }) } })).body.answer);
  assert.deepEqual(leads, [`${LONG} It is 7.`, `${LONG} It is 7.`, `The "two" ${LONG.slice(4)} It is 7.`, "It is 7."]);
});

test("answers the reasoning when the lookup has nothing", async () => {
  const { status, body } = await call(service, get("/v1/a?token=none&question=Why%20does%20it%20matter%3F"), { ...openLimits, AI: says(LONG) });
  assert.deepEqual([status, body.answer, body.found], [200, LONG, true]);
});

test("falls back to the lookup when the model is out, and never asks it for a plain lookup", async () => {
  const out = { run: mock.fn(async () => { throw new Error("no allowance left"); }) };
  assert.equal((await call(service, get("/v1/a?token=UNI&question=Why%3F"), { ...openLimits, AI: out })).body.answer, "It is 7.");
  const quiet = says(LONG);
  assert.equal((await call(service, get("/v1/a?token=UNI&question=What%20is%20it%3F"), { ...openLimits, AI: quiet })).body.answer, "It is 7.");
  assert.equal(quiet.run.mock.callCount(), 0);
});
