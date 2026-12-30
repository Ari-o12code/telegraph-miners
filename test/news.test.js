import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { makeTable, readEvents } from "../miners/news/feeds.js";
import { findHeadlines, topicIn, windowOf } from "../miners/news/headlines.js";
import { answerNews } from "../miners/news/answer.js";
import { wants } from "../miners/news/judge.js";
import { OUTLETS } from "../miners/news/outlets.js";
import { json, mockFetch } from "./helpers.js";

const NOW = Date.parse("2026-12-29T18:00:00Z");
const outlet = (domain) => Object.keys(OUTLETS).indexOf(domain).toString(36);
const row = (hours, domain, heat, title, tags = "") => [`${title}|${tags}`, [(hours * 60).toString(36), outlet(domain), heat.toString(36), "/story"].join("|")];
const rows = [
  row(2, "bbc.co.uk", 30, "Leaders agree a new climate deal in Geneva"), row(3, "thehindu.com", 28, "World leaders agree new climate deal at Geneva talks"), row(5, "cnbc.com", 9, "Nvidia shares rise after chip news"), row(8, "punchng.com", 8, "Lagos opens a new rail bridge to traffic"),
  row(30, "reuters.com", 4, "Nvidia unveils a new chip for robots"), row(31, "theguardian.com", 4, "Nvidia unveils new chip for robots"), row(40, "forbes.com", 0, "How AI changes the way farms are run"), row(50, "bbc.com", 2, "Air traffic delays said to ease"), row(51, "bbc.com", 2, "Tedros warns of a measles rise", "whorg"),
];
const table = makeTable(NOW / 60_000, ...[0, 1].map((part) => rows.map((one) => one[part]).join("\n")));
const ask = (params, on = {}) => { mockFetch({ "en.wikipedia.org": () => new Response("", { status: 503 }), "hn.algolia.com": () => json({ hits: [] }), ...on }); return findHeadlines(params, NOW, table); };
afterEach(() => mock.restoreAll());

test("finds the subject and the period in a question", () => {
  assert.deepEqual(["What are the latest headlines about Nvidia this week?", "Bitcoin ETF", "breaking news", "What is happening with the UK economy?", 'headlines on "quantum computing" today'].map(topicIn), ["Nvidia", "Bitcoin ETF", "", "UK economy", "quantum computing"]);
  assert.deepEqual([windowOf("in the last 6 hours", NOW).label, windowOf("since 1 December 2026", NOW).label, windowOf("", NOW).label], ["the last 6 hours", "since 2026-12-01", "the last 7 days"]);
});

test("puts the most carried match first, once, with its publisher and link", async () => {
  const found = await ask({ topic: "Latest news about Nvidia" });
  assert.equal(found.top_headline, "Nvidia shares rise after chip news");
  assert.equal(found.headlines.filter((line) => /unveils/.test(line)).length, 1);
  assert.equal(found.urls[0], "https://cnbc.com/story");
  assert.match(found.answer, /^The top headline on Nvidia for the last 7 days is "Nvidia shares rise after chip news" \(CNBC, 2026-12-29\)\. Other headlines: /);
});

test("top stories are the ones most outlets ran", async () => {
  const found = await ask({ topic: "breaking news" });
  assert.equal(found.top_headline, "Leaders agree a new climate deal in Geneva");
  assert.equal(found.headlines.filter((line) => /climate/.test(line)).length, 1);
});

test("short words match whole words only", async () => {
  assert.deepEqual((await ask({ topic: "AI" })).headlines, ["How AI changes the way farms are run (Forbes)"]);
});

test("finds a story by another name for its subject, and says when only part of a topic matched", async () => {
  assert.equal((await ask({ topic: "World Health Organization" })).top_headline, "Tedros warns of a measles rise");
  assert.match((await ask({ topic: "Nvidia recall" })).answer, /^No headline for the last 7 days names all of "Nvidia recall"\. The closest, on Nvidia, is "Nvidia shares rise/);
});

test("reads Wikipedia's events for older days, and says when nothing was found", async () => {
  const text = "*[[Volcanic eruption|Eruptions]]\n**A volcano in [[Iceland]] erupts and closes a road near [[Grindavik]]. [https://example.org/volcano (Reuters)]\n**No link here";
  assert.deepEqual(readEvents(text, 5).map(({ title, source, url }) => [title, source, url]), [["A volcano in Iceland erupts and closes a road near Grindavik", "Reuters", "https://example.org/volcano"]]);
  const found = await ask({ topic: "Iceland volcano in November 2026" }, { "en.wikipedia.org": () => json({ parse: { wikitext: text } }) });
  assert.deepEqual(found.sources, ["Wikipedia current events"]);
  assert.match((await ask({ topic: "zzyqplon widgets" })).answer, /^I found no headlines on zzyqplon widgets/);
});

test("reads two subjects joined by and as either one", async () => {
  assert.deepEqual(["freshest rail and climate headlines", "most recent rail and climate news", "rail and climate briefing"].map(topicIn), Array(3).fill("rail and climate"));
  const { top_headline: top, headlines } = await ask({ topic: "newest rail and climate headlines" });
  assert.match(top, /rail bridge/);
  assert.equal(headlines.length, 2);
});

test("tells a headline to sort, a question to reason out and a lookup apart", () => {
  const kinds = [["Rookie pitcher throws a no-hitter in Boston", "Which section does this headline belong in?"], ["", 'Classify the headline "Rail strike ends after pay deal"'], ["local news", "How should an editor confirm a viral photo before running it?"], ["Lisbon metro", "What are the latest headlines on the Lisbon metro?"], ["Lisbon metro", "Find the newest story on the Lisbon metro and say when it reopens."], ["breaking news", ""]];
  assert.deepEqual(kinds.map((one) => wants(...one)), ["sort", "sort", "think", "list", "tell", "list"]);
});

test("sorts a headline by its words when the model is away", async () => {
  const found = await answerNews({ topic: "Rookie striker wins the league title for Porto", question: "Which category does this headline fit?" }, null, NOW, table);
  assert.equal(found.category, "Sports");
  assert.match(found.answer, /^This story belongs in Sports\. It speaks of striker, league\./);
});

test("counts and lists Hacker News stories between two dates, newest first", async () => {
  const hit = (title, date) => ({ title, url: "https://example.org/a", created_at_i: Date.parse(date) / 1000, points: 5, objectID: "1" });
  mockFetch({ "hn.algolia.com": () => json({ nbHits: 2, hits: [hit("Older beekeeping story", "2023-05-02T08:00:00Z"), hit("Newer beekeeping story", "2023-05-03T08:00:00Z")] }) });
  const found = await answerNews({ topic: "beekeeping", question: "On Hacker News, how many beekeeping stories were posted from 2023-05-01 to 2023-05-04? List them newest first." }, null, NOW, table);
  assert.equal(found.count, 2);
  assert.match(found.answer, /^Hacker News has 2 stories matching beekeeping from 2023-05-01 to 2023-05-04\. They are, newest first: "Newer/);
});

test("answers from the model with the headlines behind it, and falls back to the list", async () => {
  mockFetch({ "en.wikipedia.org": () => new Response("", { status: 503 }), "hn.algolia.com": () => json({ hits: [] }) });
  const params = { topic: "Nvidia", question: "What is the latest on Nvidia, and what did it unveil?" };
  const ai = { run: async () => ({ response: '{"answer":"Nvidia unveiled a new chip for robots, Reuters reports."}' }) };
  assert.match((await answerNews(params, ai, NOW, table)).answer, /^Nvidia unveiled a new chip for robots, Reuters reports\. The top headline on Nvidia/);
  assert.match((await answerNews(params, null, NOW, table)).answer, /^The top headline on Nvidia/);
});
