import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { plan } from "../miners/search/live.js";
import { bestSentence, boxFact, closest, factsBox, fitting, leadingRow, plainText, terms } from "../miners/search/pages.js";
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

test("reads the fact asked for from the facts box, and leaves an unrelated page alone", () => {
  const peak = { title: "Mount Batur", text: "Mount Batur is a volcano in Bali, i.e. an Indonesian island. It last erupted in 2000.", facts: "elevation m: 1717; location: Bali, Indonesia", passages: [] };
  assert.equal(closest([peak], "How high is Mount Batur?"), 'Mount Batur: elevation 1717 m. Mount Batur is a volcano in Bali, i.e. an Indonesian island. (Wikipedia, "Mount Batur")');
  assert.equal(boxFact({ title: "Mayor of Leeds", facts: "incumbent: Ada Bell; incumbentsince: 2025" }, "Who is the mayor of Leeds?"), "Mayor of Leeds: incumbent Ada Bell.");
  assert.equal(boxFact(peak, "Why is Mount Batur active?"), null);
  assert.equal(closest([{ title: "Comet (2031 film)", text: "Comet is a drama about two pilots.", passages: [] }], "When is Ramadan in 2031?"), null);
  assert.deepEqual(plan("How many people live in Uruguay?")[0].params, { indicator: "population", country: "Uruguay" });
});

test("puts the page that fits the question first, and reads an article as plain lines", () => {
  const order = (titles, text) => fitting(titles.map((title) => ({ title })), text)[0].title;
  assert.equal(order(["List of Booker Prize winners", "2019 Booker Prize", "2025 Booker Prize"], "Who won the 2025 Booker Prize?"), "2025 Booker Prize");
  assert.equal(order(["Ibuprofen", "Hydrocodone/ibuprofen"], "side effects of ibuprofen"), "Ibuprofen");
  assert.equal(plainText("== Uses ==\n'''It''' is {{convert|5|km|mi}} long.<ref>{{cite web|url=x}}</ref>\n* See [[Oslo|the city]]{{efn|{{nowrap|a}}}}\n[[File:a.png|thumb|A [[map]]]]"), "== Uses ==\nIt is 5 km long.\nSee the city");
  assert.equal(plan("What is the exchange rate of the euro to the naira today?")[0].params.to_currency, "NGN");
  assert.equal(boxFact({ title: "2025 Booker Prize", facts: "date: 10 November 2025; winner: A. Writer" }, "Who won the 2025 Booker Prize?"), "2025 Booker Prize: winner A. Writer.");
});

test("reads the leader of a ranked table, and both halves of a who and when question", () => {
  const table = '{| class="wikitable sortable"\n! Rank !! Tower !! City !! Height<br>m\n|-\n| 1 || [[Blue Tower]] || [[Kano]] || {{convert|300|m|ft}}\n|-\n| 2 || Red Tower || Jos || 200\n|}';
  assert.deepEqual(leadingRow(table), [["Tower", "Blue Tower"], ["City", "Kano"], ["Height m", "300 m"]]);
  assert.equal(leadingRow("no table here"), null);
  assert.match(boxFact({ title: "Acme", facts: "founders: Ann Bee; founded: 1971" }, "Who founded Acme and when was it founded?"), /Ann Bee.*1971/);
});

test("sends questions on who runs a company to company profiles, and quotes no gossip", () => {
  assert.deepEqual(plan("Who is the CEO of Volvo Cars?").map(({ params }) => params), [{ company: "Volvo Cars" }]);
  assert.deepEqual(plan("How many employees does Nestlé have?").map(({ params }) => params), [{ company: "Nestlé" }]);
  const page = { title: "Acme", text: "Acme is a maker of anvils. Its chief executive was accused of an affair with a rival of the board. Its chief executive is Ann Bee, who joined the board in 2020." };
  assert.doesNotMatch(bestSentence([page], "Acme chief executive board")?.line ?? "", /affair/);
});
