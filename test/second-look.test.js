import assert from "node:assert/strict";
import { test } from "node:test";
import { createService } from "../lib/service.js";

const open = { limit: async () => ({ success: true }) };
const service = createService({
  about: { service: "Test", paths: ["/v1/x"], sources: [] }, tellsRefusals: true,
  reviews: { field: "tests", outs: ["passed"] },
  routes: { "/v1/x": { params: { subject: { required: true, max: 6000, multiline: true } }, reads: "subject", handle: async () => ({ passed: null, answer: "Drafted by code." }) } },
});
const ask = async (query, reply) => {
  const seen = [];
  const AI = { run: async (_, { messages }) => { seen.push(messages[1].content); if (reply instanceof Error) throw reply; return { response: JSON.stringify(reply) }; } };
  const response = await service.fetch(new Request(`https://x.test/v1/x?${new URLSearchParams(query)}`), { AI, CALLER_LIMIT: open, TOTAL_LIMIT: open });
  return { body: await response.json(), seen };
};
const question = { subject: "a thing", question: "Did the thing pass its test last week?" };

test("a draft that fits goes out as it is", async () => {
  const { body, seen } = await ask(question, { fits: true, answer: null });
  assert.equal(body.answer, "Drafted by code.");
  assert.match(seen[0], /Drafted by code/);
});

test("a draft that misses is rewritten, with only the declared fields", async () => {
  const { body } = await ask(question, { fits: false, answer: "Yes, it passed with 12 of 12.", values: { passed: true, extra: "no" } });
  assert.equal(body.answer, "Yes, it passed with 12 of 12.");
  assert.equal(body.passed, true);
  assert.equal(body.extra, undefined);
});

test("the draft stands when the model is out, and a bare name isn't reviewed", async () => {
  assert.equal((await ask(question, new Error("4006"))).body.answer, "Drafted by code.");
  assert.equal((await ask({ subject: "a thing" }, { fits: false, answer: "Something else entirely." })).seen.length, 0);
});
