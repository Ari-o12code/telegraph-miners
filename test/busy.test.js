import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { review } from "../miners/critique/review.js";
import { checkClaim } from "../miners/facts/check.js";
import { fetchPage, readHtml } from "../miners/reader/page.js";
import { byPatterns, readContent } from "../miners/reader/read.js";
import { abstractOf } from "../miners/research/evidence.js";
import { research } from "../miners/research/research.js";
import { byWords, sentiment } from "../miners/sentiment/tone.js";
import { translate } from "../miners/translate/translate.js";
import { json, mockFetch } from "./helpers.js";

const says = (reply) => ({ run: mock.fn(async () => ({ response: JSON.stringify(reply) })) });
const out = { run: async () => { throw new Error("no allowance left"); } };
const ABSTRACT = "Treated nets lowered child deaths in every trial that was pooled here. The effect was about one fifth in areas with steady malaria spread across the seasons.";
const index = Object.fromEntries([...new Set(ABSTRACT.split(" "))].map((word) => [word, ABSTRACT.split(" ").flatMap((one, i) => (one === word ? [i] : []))]));
const alex = { results: [{ title: "Insecticide nets and child deaths from malaria: a review", publication_year: 2018, doi: "https://doi.org/10.1000/nets", cited_by_count: 900, abstract_inverted_index: index, authorships: [{ author: { display_name: "A. Bello" } }], type: "review" }] };
const web = { "api.openalex.org": () => json(alex), "en.wikipedia.org": () => json({ query: {} }) };
afterEach(() => mock.restoreAll());

test("puts an abstract's words back in order", () => assert.equal(abstractOf(index), ABSTRACT));

test("cites only the studies it read, by number", async () => {
  mockFetch(web);
  const found = await research({ question: "Do insecticide nets reduce child deaths from malaria?" }, says({ answer: "Yes, treated nets reduce child deaths by about a fifth where malaria is steady [1]. The size varies by place [9].", used: [1, 9], brief: "Treated nets cut child deaths by about a fifth." }));
  assert.deepEqual([found.source_count, found.sources], [1, ["https://doi.org/10.1000/nets"]]);
  assert.match(found.answer, /Sources: \[1\] Insecticide nets/);
});

test("still reports the closest study when the model is out", async () => {
  mockFetch(web);
  const found = await research({ question: "Do insecticide nets reduce child deaths from malaria?" }, out);
  assert.match(found.answer, /about one fifth/);
  assert.equal(found.judged_by, null);
});

test("gives one of four verdicts and strips the wrapping off a claim", async () => {
  mockFetch({ "en.wikipedia.org": () => json({ query: {} }) });
  const found = await checkClaim({ claim: "Is it true that sharks are mammals?" }, says({ verdict: "false", reasoning: "Sharks are fish: they breathe through gills and have no fur.", used: [] }));
  assert.deepEqual([found.claim, found.verdict], ["sharks are mammals?", "false"]);
  assert.match(found.answer, /^False\. Sharks are fish/);
  assert.equal((await checkClaim({ claim: "Sharks are mammals." }, out)).verdict, "unverifiable");
});

test("a serious finding never goes with an approval", async () => {
  const found = await review({ code: "def mean(xs): return sum(xs) / len(xs)" }, says({ verdict: "approve", summary: "It averages a list.", findings: [{ severity: "low", problem: "No docstring", fix: "Add one" }, { severity: "high", problem: "An empty list divides by zero", fix: "Return 0 or raise" }] }));
  assert.equal(found.verdict, "request_changes");
  assert.match(found.findings[0], /^high: An empty list/);
});

test("reviews what a GitHub link holds", async () => {
  const seen = mockFetch({ "patch-diff.githubusercontent.com": () => new Response("+const a = 1;") });
  const ai = says({ verdict: "comment", summary: "It adds a constant.", findings: [] });
  await review({ code: "Review https://github.com/o/r/pull/12" }, ai);
  assert.equal(seen[0].href, "https://patch-diff.githubusercontent.com/raw/o/r/pull/12.diff");
  assert.match(ai.run.mock.calls[0].arguments[1].messages[1].content, /const a = 1/);
});

test("keeps a translation's own punctuation and needs a language", async () => {
  const found = await translate({ text: "Wait, please.", target_language: "French" }, says({ translation: "Attendez — s'il vous plaît.", source_language: "English", target_language: "French", note: null }));
  assert.equal(found.translation, "Attendez — s'il vous plaît.");
  await assert.rejects(translate({ text: "Hello there" }, out), /language/);
});

test("reads a page's title, text and own fields, without its scripts", () => {
  const page = readHtml('<title>Oak &amp; Co</title><meta property="og:description" content="Joinery in Ibadan"><script>steal()</script><nav>Home</nav><p>Open <b>daily</b></p><p>Call 0800</p>');
  assert.deepEqual([page.title, page.metas["og:description"], page.text], ["Oak & Co", "Joinery in Ibadan", "Open daily\nCall 0800"]);
});

test("never follows a page to a private address", async () => {
  const seen = mockFetch({ "example.com": () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest" } }) });
  await assert.rejects(fetchPage(new URL("https://example.com/a")));
  assert.equal(seen.length, 1);
  await assert.rejects(readContent({ content: "http://127.0.0.1/x" }, out));
});

test("says what a document does not state", async () => {
  const found = await readContent({ content: "Total: $40, paid 2 May 2026", fields: "total, merchant" }, says({ values: [{ name: "total", value: "$40" }, { name: "merchant", value: null }], title: "Receipt", entities: ["$40"] }));
  assert.equal(found.answer, "total: $40. Not stated: merchant.");
  assert.deepEqual(byPatterns("Merchant: Oak Lane\nTotal: $40.50", "merchant, total, email"), [{ name: "merchant", value: "Oak Lane" }, { name: "total", value: "$40.50" }, { name: "email", value: null }]);
});

test("reads sentiment from words when the model is out", async () => {
  assert.deepEqual(["Great room and friendly staff", "Never again, awful and slow", "The bus leaves at nine", "not bad at all"].map((text) => byWords(text).label), ["positive", "negative", "neutral", "positive"]);
  assert.equal((await sentiment({ text: "The meal was awful" }, out)).sentiment, "negative");
});

test("reader: without the model, reads names, gist, questions and unlabelled values", () => {
  const text = "By Ann Bell. The bridge reopened on 4 May 2026 after repairs that cost $2,000. Tom Reed cut the ribbon at noon.";
  const one = (fields) => byPatterns(text, fields)[0].value;
  assert.equal(one("author"), "Ann Bell");
  assert.equal(one("Extract the names of the people from the text"), "Ann Bell; Tom Reed");
  assert.match(one("Who cut the ribbon?"), /Tom Reed/);
  assert.match(one("summary"), /reopened/);
  assert.equal(one("end date"), null);
});
