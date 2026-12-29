import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { plan } from "../miners/search/live.js";
import { factsBox, terms } from "../miners/search/pages.js";
import { search } from "../miners/search/search.js";
import { json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const NOW = Date.parse("2026-12-29T18:00:00Z");
const page = { title: "Lagos Rail Mass Transit", index: 1, extract: "Lagos Rail Mass Transit is an urban rail system in Lagos. Its Blue Line opened in 2023.", canonicalurl: "https://en.wikipedia.org/wiki/Lagos_Rail_Mass_Transit", revisions: [{ timestamp: "2026-12-01T00:00:00Z" }] };
const web = {
  "en.wikipedia.org": ({ searchParams }) => json(searchParams?.get("action") === "parse" ? { parse: { wikitext: "" } } : { query: { pages: { 1: page } } }),
  "hn.algolia.com": () => json({ hits: [] }),
  "miner-news.plain-checks.workers.dev": () => json({ answer: 'The top headline on Lagos rail is "x"', headlines: ["Lagos opens a new rail stop (Punch)"], urls: ["https://punchng.com/a"], published: ["2026-12-28T00:00:00Z"] }),
};

test("sends a question about a live figure to the service that reads it", () => {
  const cases = { "What is the price of Dogecoin?": "PRICES", "EUR to JPY today": "CONVERT", "What is the 30-year mortgage rate?": "RATES", "How cold is it in Helsinki?": "WEATHER", "Unemployment in Spain": "ECONOMY", "Who wrote Things Fall Apart?": undefined };
  for (const [text, name] of Object.entries(cases)) assert.equal(plan(text)[0]?.name, name, text);
  assert.equal(terms("What's the latest version of Django?"), "version Django");
});

test("reads the facts box of an article without its markup", () => {
  assert.equal(factsBox("{{Infobox software\n| name = Tool\n| latest release version = 4.2<ref>x</ref>\n| developer = [[Some Group|The Group]]\n| logo = a.png\n}}\nText"), "name: Tool; latest release version: 4.2; developer: The Group");
});

test("answers from the results with the pages used first, and falls back without the model", async () => {
  mockFetch(web);
  const ai = { run: async () => ({ response: '{"answer":"A new stop opened on 28 December 2026, Punch reports.","used":[2]}' }) };
  const found = await search({ query: "Lagos rail news" }, { AI: ai }, NOW);
  assert.equal(found.urls[0], "https://punchng.com/a");
  assert.match(found.answer, /^A new stop opened/);
  const plain = await search({ query: "Lagos rail news" }, {}, NOW);
  assert.match(plain.answer, /^Lagos Rail Mass Transit is an urban rail system in Lagos\. Its Blue Line opened in 2023\. \(Wikipedia, "Lagos Rail Mass Transit"\) In the news: "Lagos opens a new rail stop \(Punch\)", 2026-12-28\.$/);
});
