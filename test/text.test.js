import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { reply } from "../miners/answers/reply.js";
import { findWeaknesses, ownerPowers } from "../miners/audit/patterns.js";
import { audit } from "../miners/audit/review.js";
import { checkDocument } from "../miners/documents/check.js";
import { byRules as fixGrammar } from "../miners/grammar/rules.js";
import { proofread } from "../miners/grammar/proofread.js";
import { byRules, extract, wanted } from "../miners/keywords/extract.js";
import { settle } from "../miners/facts/rules.js";
import { byWords } from "../miners/sentiment/tone.js";
import { json, mockFetch } from "./helpers.js";

const says = (said) => ({ run: mock.fn(async () => ({ response: JSON.stringify(said) })) });
const out = { run: async () => { throw new Error("no allowance left"); } };
afterEach(() => mock.restoreAll());

const BANK = `pragma solidity ^0.8.0; contract Bank { mapping(address => uint) balances;
  function deposit() external payable { balances[msg.sender] += msg.value; }
  function withdraw() external { uint a = balances[msg.sender]; (bool ok,) = msg.sender.call{value: a}(""); require(ok); balances[msg.sender] = 0; } }`;

test("finds weaknesses in contract source and leaves guarded code alone", () => {
  const titles = (code) => findWeaknesses(code).map(({ title }) => title);
  assert.deepEqual(titles(BANK), ["reentrancy: money is sent before the balance is updated"]);
  assert.deepEqual(titles(BANK.replace("function withdraw() external", "function withdraw() external nonReentrant")), []);
  const token = (guard) => `pragma solidity ^0.8.20; contract T { function mint(address to, uint n) external ${guard} { _mint(to, n); } }`;
  assert.deepEqual([titles(token("")), titles(token("onlyOwner"))], [["anyone can mint tokens"], []]);
  assert.deepEqual(titles("pragma solidity ^0.6.0; contract W { address owner; function go() public { require(tx.origin == owner); } }"), ["access check by tx.origin"]);
  assert.deepEqual(titles("pragma solidity 0.8.19; contract L { function pick() external view returns (uint) { return uint(keccak256(abi.encode(block.timestamp))) % 9; } function winner() internal {} }"), []);
  assert.deepEqual(ownerPowers(token("onlyOwner")), ["mint"]);
});

test("audits with the model, and by patterns without it", async () => {
  const found = await audit({ contract: BANK }, says({ findings: [{ severity: "critical", title: "Reentrancy in withdraw", fix: "Set the balance to zero before the call." }], risk: "low", summary: "It isn't safe: the funds can be drained." }));
  assert.deepEqual([found.risk_level, found.vulnerability_count, found.safe], ["critical", 1, false]);
  assert.match(found.answer, /^Critical risk, with 1 finding\. It isn't safe/);
  const plain = await audit({ contract: BANK }, out);
  assert.deepEqual([plain.risk_level, plain.judged_by], ["critical", "pattern checks"]);
});

test("reads the code behind a proxy", async () => {
  const front = `0x${"a".repeat(40)}`;
  const back = `0x${"b".repeat(40)}`;
  mockFetch({ "sourcify.dev": (url) => json(String(url).includes(back) ? { compilation: { name: "Vault" }, sources: { "Vault.sol": { content: BANK } } } : { compilation: { name: "Proxy" }, sources: { "Proxy.sol": { content: "contract Proxy {}" } }, proxyResolution: { isProxy: true, implementations: [{ address: back }] } }) });
  const found = await audit({ contract: `Audit ${front} on Base` }, out);
  assert.match(found.answer, /^Vault at 0xa+ on Base: Critical risk, with 1 finding\..*It is a proxy/);
});

test("takes keywords by statistics when the model is out, and as many as asked", async () => {
  assert.deepEqual([wanted("Extract the top five keywords"), wanted("give me 7 key phrases"), wanted("keywords please")], [5, 7, null]);
  const text = "Extract keywords: Solar panels convert sunlight into electricity. Modern solar panels use silicon cells, and silicon cells lose power in heat.";
  assert.ok(byRules(text).some((term) => term.includes("solar panels")));
  assert.equal((await extract({ text, question: `Give 3 keywords. ${text}` }, out)).keywords.length, 3);
  assert.match((await extract({ text }, says({ keywords: ["solar panels", "Solar panels", "silicon cells"], topic: "Solar power" }))).answer, /^Keywords: Solar panels, silicon cells\./);
});

test("lists corrections, or says the text is right", async () => {
  const fixed = await proofread({ text: "She dont like it" }, says({ original: "She dont like it", corrected: "She doesn't like it.", changes: [{ from: "dont", to: "doesn't", why: "agreement" }], language: "English" }));
  assert.match(fixed.answer, /^Corrected: She doesn't like it\. 1 correction: "dont" to "doesn't" \(agreement\)\.$/);
  const right = await proofread({ text: "She likes it." }, says({ original: "She likes it.", corrected: "She likes it.", changes: [] }));
  assert.deepEqual([right.has_errors, right.error_count], [false, 0]);
});

test("gives a document verdict with evidence", async () => {
  const found = await checkDocument({ document: "Birth certificate dated 30 February 1999" }, says({ verdict: "forged", confidence: 0.9, evidence: ["30 February does not exist"], reason: "The date can't exist.", next: "Ask the registry." }));
  assert.deepEqual([found.authentic, found.verdict], [false, "forged"]);
  assert.match(found.answer, /^No, it is not authentic\. It appears forged\. The date can't exist\. Evidence: 30 February does not exist\./);
});

test("answers with notes from the encyclopedia, and credits only those it used", async () => {
  mockFetch({ "en.wikipedia.org": () => json({ query: { pages: { 1: { index: 1, title: "Things Fall Apart", extract: "Things Fall Apart is a 1958 novel by the Nigerian author Chinua Achebe." }, 2: { index: 2, title: "Fall", extract: "Autumn, also known as fall, is one of the four seasons of the year." } } } }) });
  const ai = says({ answer: "Chinua Achebe wrote it, in 1958.", short: "Chinua Achebe", confidence: 0.98, used: ["Things Fall Apart"] });
  const found = await reply({ question: "Who wrote Things Fall Apart?" }, ai);
  assert.deepEqual([found.short_answer, found.sources], ["Chinua Achebe", ["Wikipedia: Things Fall Apart"]]);
  assert.match(ai.run.mock.calls[0].arguments[1].messages[1].content, /Looked up in Wikipedia: Things Fall Apart: /);
});

test("checks a document by its dates, sums and marks when the model is out", async () => {
  const of = async (document) => { const found = await checkDocument({ document }, out); return [found.verdict, found.judged_by]; };
  assert.deepEqual(await of("Tenancy agreement dated 31 April 2026, signed by both parties."), ["suspicious", "rules"]);
  assert.deepEqual(await of("Invoice 88 of 3 May 2026: chairs $80.00, delivery $15.00, total $95.00."), ["authentic", "rules"]);
  assert.deepEqual(await of("Invoice 88 of 3 May 2026: chairs $80.00, delivery $15.00, total $125.00."), ["suspicious", "rules"]);
  assert.deepEqual(await of("Ministry of Lands letter, 2 June 2026, from lands.office@yahoo.com, sent with a different font in the amount and edited in Photoshop."), ["forged", "rules"]);
  assert.match((await checkDocument({ document: "How do examiners date the ink on a will?" }, out)).answer, /^The usual checks for a legal document/);
});

test("answers from the passage given when the model is out", async () => {
  const found = await reply({ question: "Context: The ferry leaves at noon from pier four each day. Tickets cost nine pounds for adults and four for children. Question: How much do adult tickets cost?" }, out);
  assert.match(found.answer, /nine pounds/);
  assert.equal(found.judged_by, "the closest passage");
});

test("keywords: phrases stop at verbs, and names stay whole", () => {
  const found = byRules("Our quarterly revenue rose 9% on Tuesday, driven by cloud subscriptions in Canada. Operating margin fell because Acme Corp hired new engineers.");
  for (const term of ["quarterly revenue", "cloud subscriptions", "operating margin", "Canada", "Acme Corp"]) assert.ok(found.includes(term), `${term} in ${found}`);
  assert.ok(!found.some((term) => /rose|driven|hired|Tuesday/i.test(term)), String(found));
});

test("sentiment: word lists follow negation, sarcasm, strength and the last but", () => {
  const label = (text) => byWords(text).label;
  assert.equal(label("Couldn't be happier with the repair."), "positive");
  assert.equal(label("Great, it broke again. Thanks a lot."), "negative");
  assert.equal(label("I wouldn't recommend this garage."), "negative");
  assert.equal(label("I love the colour but hate the fabric."), "mixed");
  assert.equal(label("Shares slumped after the profit warning."), "negative");
  assert.equal(label("The train leaves from platform 4."), "neutral");
});

test("facts: a line of the article settles a claim, or nothing is said", () => {
  const verdict = (claim, title, text, more = {}) => settle(claim, [{ title, text, ...more }])?.verdict ?? null;
  assert.equal(verdict("Lagos is in Ghana.", "Lagos", "Lagos is a large port city in southwestern Nigeria."), "false");
  assert.equal(verdict("Lagos is in Nigeria.", "Lagos", "Lagos is a large port city in southwestern Nigeria."), "true");
  assert.equal(verdict("Marie Curie died in 1930.", "Marie Curie", "Marie Curie was a physicist and chemist.", { facts: "birth date: 1867-11-07; death date: 1934-07-04" }), "false");
  assert.equal(verdict("The dam opened in 1970.", "Dam", "The dam was opened to traffic in the summer of 1970 by the king."), "true");
  assert.equal(verdict("The dam opened in 1971.", "Dam", "The dam was opened to traffic in the summer of 1970 by the king."), null);
  assert.equal(verdict("K2 is the highest mountain on Earth.", "K2", "K2 is the second-highest mountain on Earth, after Mount Everest."), null);
});

test("grammar: corrects plain faults without the model, and leaves right text alone", () => {
  const right = (text) => fixGrammar(text)?.corrected ?? text;
  const pairs = { "He dont know the answer.": "He doesn't know the answer.", "Their waiting at the bus stop.": "They're waiting at the bus stop.", "We should of left sooner.": "We should have left sooner.", "This bag is cheaper then mine.": "This bag is cheaper than mine.", "Your late again": "You're late again.", "She didn't saw the sign.": "She didn't see the sign.", "One of the lights are broken.": "One of the lights is broken.", "I would of went with them.": "I would have gone with them.", "Me and her was at the park.": "She and I were at the park.", "The box of nails are empty.": "The box of nails is empty.", "The plan is ready now, it needs one more vote.": "The plan is ready now; it needs one more vote." };
  for (const [wrong, good] of Object.entries(pairs)) assert.equal(right(wrong), good);
  for (const text of ["The boys were tired, but the girl was not.", "It's late, so we should go.", "To many voters, the plan made sense.", "If he were taller, he would play."]) assert.deepEqual(fixGrammar(text).changes, [], text);
});
