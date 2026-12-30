import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import service from "../miners/papers/index.js";
import { rank, readTopic, searchPapers, waits } from "../miners/papers/search.js";
import { call, get, json, mockFetch } from "./helpers.js";

Object.assign(waits, { pauses: [1], help: [1], enough: 40 });
afterEach(() => mock.restoreAll());
const work = (title, DOI, extra) => ({ title: [title], DOI, issued: { "date-parts": [[2020]] }, score: 10, "is-referenced-by-count": 5, author: [{ family: "Ada" }], ...extra });
const crossref = (items, total = items.length) => () => json({ message: { "total-results": total, items } });
const feed = (entries) => () => new Response(`<feed><opensearch:totalResults>${entries.length}</opensearch:totalResults>${entries.map(([id, title]) => `<entry><id>http://arxiv.org/abs/${id}v2</id><title>${title}</title><published>2017-06-12T00:00:00Z</published><author><name>A. Vaswani</name></author></entry>`).join("")}</feed>`);

test("finds the topic and years in a question", () => {
  assert.deepEqual(readTopic("Find recent papers on graph neural networks for drug discovery", 2026), { topic: "graph neural networks for drug discovery", from: 2024, to: null });
  assert.deepEqual(readTopic("papers on new york air quality", 2026), { topic: "new york air quality", from: null, to: null });
  assert.deepEqual(readTopic("What are the most cited papers about CRISPR off-target effects published since 2020?"), { topic: "CRISPR off-target effects", from: 2020, to: null });
  assert.deepEqual(readTopic("papers in 2023 on quantum error correction"), { topic: "quantum error correction", from: 2023, to: 2023 });
  assert.equal(readTopic('Who wrote "Deep Residual Learning for Image Recognition"?').topic, "Deep Residual Learning for Image Recognition");
  assert.throws(() => readTopic("find me some papers"), { status: 400 });
});

test("puts an exact title first and drops notices and copies", () => {
  const items = [
    { title: "Attention in cats", doi: "10.1000/a", cited: 900, score: 9, from: "Crossref" }, { title: "Attention Is All You Need", doi: "10.1000/b", cited: 40, score: 10, from: "Crossref" },
    { title: "Attention Is All You Need", doi: "10.48550/arXiv.1706.03762", cited: 0, score: 0, from: "arXiv" }, { title: "Correction to: Attention is all you need", doi: "10.1000/c", cited: 0, score: 11, from: "Crossref" }, { title: "Attention is not a DOI", doi: "nope", cited: 0, score: 11, from: "Crossref" },
  ];
  assert.deepEqual(rank("attention is all you need", items).map(({ doi }) => doi), ["10.48550/arXiv.1706.03762", "10.1000/a"]);
  const named = [{ title: "Better methods for stochastic optimization", doi: "10.1000/d", cited: 90, score: 10, from: "Crossref" }, { title: "Adam: A Method for Stochastic Optimization", doi: "10.48550/arXiv.1412.6980", cited: 0, score: 1, from: "arXiv" }];
  assert.equal(rank("a method for stochastic optimization", named)[0].doi, "10.48550/arXiv.1412.6980");
});

test("answers with titles and DOIs in the same order", async () => {
  mockFetch({ "api.crossref.org": crossref([work("Malaria &amp;ndash; diagnosis with machine learning", "10.1000/x"), work("Unrelated gardening notes", "10.1000/y")], 321), "export.arxiv.org": feed([]) });
  const found = await searchPapers({ query: "machine learning for malaria diagnosis" });
  assert.deepEqual([found.paper_titles, found.dois, found.total_matches], [["Malaria – diagnosis with machine learning"], ["10.1000/x"], 321]);
  assert.ok(found.brief.length <= 80);
  assert.match(found.answer, /^The closest paper on machine learning for malaria diagnosis: "Malaria/);
});

const cited = (rows) => () => json({ results: rows.map(([title, doi, cited_by_count]) => ({ title, doi: `https://doi.org/${doi}`, publication_year: 2020, cited_by_count, authorships: [{ author: { display_name: "Pat Lewis" } }] })) });

test("puts the paper everyone cites first, and does without that source when it is busy", async () => {
  const rows = cited([["Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks", "10.48550/arxiv.2005.11401", 35_000]]);
  const others = { "api.crossref.org": crossref([work("Retrieval-Augmented Generation", "10.1000/x"), work("Why Retrieval Augmented Generation?", "10.1000/y")]), "export.arxiv.org": feed([]) };
  mockFetch({ ...others, "api.openalex.org": rows });
  const found = await searchPapers({ query: "papers on retrieval-augmented generation in language tasks" });
  assert.equal(found.dois[0], "10.48550/arXiv.2005.11401");
  assert.match(found.answer, /Lewis, 2020.*Crossref/);
  mockFetch({ ...others, "api.openalex.org": () => json({}, 429) });
  assert.equal((await searchPapers({ query: "retrieval-augmented generation" })).source, "Crossref");
});

test("finds the classic by citations, in journals and on arXiv", async () => {
  const classic = [work("Random Forests", "10.1000/old", { "is-referenced-by-count": 130_000 }), work("Random walks", "10.1000/walk", { "is-referenced-by-count": 200_000 })];
  let asked = "";
  mockFetch({
    "api.crossref.org": (url) => crossref(url.searchParams.has("query.title") ? classic : [work("Banzhaf random forests", "10.1000/new")])(), "export.arxiv.org": feed([]), "api.openalex.org": () => json({}, 429),
    "api.datacite.org": (url) => { asked = url.searchParams.get("query"); return json({ data: [{ id: "10.48550/arxiv.1502.03167", attributes: { titles: [{ title: "Random forests for normal people" }], citationCount: 13, publicationYear: 2015, creators: [{ name: "Ioffe, Sergey" }] } }] }); },
  });
  const found = await searchPapers({ query: "random forests" });
  assert.deepEqual(found.dois, ["10.1000/old", "10.48550/arXiv.1502.03167", "10.1000/new"]);
  assert.equal(asked, "titles.title:random AND titles.title:forests AND prefix:10.48550");
  assert.match(found.answer, /Ioffe, 2015/);
});

test("asks for new papers when the question does", async () => {
  let asked = "";
  const calls = mockFetch({ "api.crossref.org": crossref([work("Small modular reactors", "10.1000/x")]), "export.arxiv.org": feed([]), "api.openalex.org": (url) => { asked = url.searchParams.get("filter"); return json({ results: [] }); } });
  await searchPapers({ query: "latest papers on small, modular reactors" });
  assert.match(asked, new RegExp(`^title.search:small modular reactors,.*publication_year:>${new Date().getUTCFullYear() - 3}$`));
  assert.ok(calls.some(({ hostname, search }) => hostname === "api.crossref.org" && search.includes(`from-pub-date:${new Date().getUTCFullYear() - 2}`)));
});

test("does not hold up an answer for one slow source", async () => {
  mockFetch({ "api.crossref.org": () => new Promise((resolve) => { setTimeout(() => resolve(json({ message: { items: [] } })), 400).unref(); }), "export.arxiv.org": feed([["1706.03762", "Attention Is All You Need"]]), "api.openalex.org": () => json({ results: [] }) });
  const started = Date.now();
  assert.deepEqual((await searchPapers({ query: "attention is all you need" })).dois, ["10.48550/arXiv.1706.03762"]);
  assert.ok(Date.now() - started < 300);
});

test("looks up a DOI, and carries on when one source is down", async () => {
  mockFetch({ "api.crossref.org": (url) => (url.pathname.includes("10.1000") ? json({ message: work("A known paper", "10.1000/z") }) : json({}, 404)) });
  assert.deepEqual((await searchPapers({ query: "doi:10.1000/z." })).dois, ["10.1000/z"]);
  await assert.rejects(searchPapers({ query: "10.9999/none" }), { status: 404 });
  mock.restoreAll();
  mockFetch({ "export.arxiv.org": feed([["1706.03762", "Attention Is All You Need"]]) });
  assert.deepEqual((await call(service, get("/v1/papers?query=attention%20is%20all%20you%20need"))).body.dois, ["10.48550/arXiv.1706.03762"]);
  assert.deepEqual((await searchPapers({ query: "10.48550/arXiv.1706.03762" })).dois, ["10.48550/arXiv.1706.03762"]);
  mock.restoreAll();
  mockFetch({});
  await assert.rejects(searchPapers({ query: "zero-knowledge proofs" }), { status: 503 });
});

test("takes an author named in the request, but not a place or a body", () => {
  assert.deepEqual(readTopic("papers by Ada Obi-Wells on tidal energy", 2026), { topic: "tidal energy", from: null, to: null, author: "Ada Obi-Wells" });
  assert.deepEqual(readTopic("Find papers written by Ada Obi since 2019", 2026), { topic: "Ada Obi", from: 2019, to: null, author: "Ada Obi" });
  assert.equal(readTopic("research by University of Jos on tides", 2026).author, undefined);
});
