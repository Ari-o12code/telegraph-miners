import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { readItems } from "../miners/news/feeds.js";
import { findHeadlines, topicIn, windowOf } from "../miners/news/headlines.js";
import { mockFetch } from "./helpers.js";

const NOW = Date.parse("2026-12-29T18:00:00Z");
const item = (title, source, hours, link) => `<item><title>${title} - ${source}</title><link>${link ?? `https://example.com/${encodeURIComponent(title)}`}</link><pubDate>${new Date(NOW - hours * 3_600_000).toUTCString()}</pubDate><source url="https://x">${source}</source></item>`;
const feed = (...items) => new Response(`<rss><channel>${items.join("")}</channel></rss>`);
afterEach(() => mock.restoreAll());

test("finds the subject and the period in a question", () => {
  assert.deepEqual(["What are the latest headlines about Nvidia this week?", "Bitcoin ETF", "breaking news", "What is happening with the UK economy?", 'headlines on "quantum computing" today'].map(topicIn), ["Nvidia", "Bitcoin ETF", "", "UK economy", "quantum computing"]);
  assert.deepEqual([windowOf("in the last 6 hours", NOW).label, windowOf("since 1 December 2026", NOW).label, windowOf("", NOW).label], ["the last 6 hours", "since 2026-12-01", "the last 7 days"]);
});

test("reads feed items, unwraps Bing's links and refuses odd ones", () => {
  const items = readItems([item("Solar &amp; wind grow fast", "Reuters", 2, "http://www.bing.com/news/apiclick.aspx?url=https%3a%2f%2fnews.example.org%2fa&amp;c=1"), item("Bad link here now", "X", 1, "javascript:alert(1)")].join(""));
  assert.deepEqual(items.map(({ title, source, url }) => [title, source, url]), [["Solar & wind grow fast", "Reuters", "https://news.example.org/a"]]);
});

test("keeps to the period, drops repeats and puts the newest full match first", async () => {
  mockFetch({
    "news.google.com": () => feed(item("Nvidia unveils a new chip for robots", "Reuters", 30), item("Nvidia shares rise after chip news", "CNBC", 5), item("Nvidia history from long ago", "Old", 400)),
    "www.bing.com": () => feed(item("Nvidia unveils new chip for robots", "BBC", 28), item("Weather stays mild", "Sky", 1)),
  });
  const found = await findHeadlines({ topic: "Latest news about Nvidia" }, NOW);
  assert.equal(found.top_headline, "Nvidia shares rise after chip news");
  assert.equal(found.headlines.filter((line) => /unveils/.test(line)).length, 1);
  assert.ok(!found.headlines.some((line) => /long ago/.test(line)));
  assert.match(found.answer, /^The top headline on Nvidia for the last 7 days is "Nvidia shares rise after chip news" \(CNBC, 2026-12-29\)\. Other headlines: /);
});

test("answers from one feed, and says when both are down", async () => {
  mockFetch({ "news.google.com": () => new Response("", { status: 403 }), "www.bing.com": () => feed(item("Lagos opens a new bridge", "Punch", 3)) });
  assert.deepEqual((await findHeadlines({ topic: "Lagos" }, NOW)).sources, ["Bing News"]);
  mockFetch({ "news.google.com": () => new Response("", { status: 403 }), "www.bing.com": () => new Response("", { status: 403 }) });
  await assert.rejects(findHeadlines({ topic: "Abuja" }, NOW), { status: 503 });
});

test("falls back on front pages when no topic is named", async () => {
  const down = () => new Response("", { status: 403 });
  mockFetch({ "news.google.com": down, "www.bing.com": down, "feeds.npr.org": down, "www.theguardian.com": down, "feeds.bbci.co.uk": () => feed(item("Leaders agree a new climate deal", "BBC News", 2)) });
  const found = await findHeadlines({ topic: "breaking news" }, NOW);
  assert.deepEqual([found.top_headline, found.sources], ["Leaders agree a new climate deal", ["BBC News"]]);
});
