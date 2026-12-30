import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { byDate, item } from "./status.fixtures.js";
import { makeTable } from "../miners/news/feeds.js";
import { findHeadlines } from "../miners/news/headlines.js";
import { searchPapers, statusOf, waits } from "../miners/papers/search.js";
import { reserve } from "../miners/reserves/reserve.js";
import { stableIn } from "../miners/reserves/stable.js";
import { json, mockFetch } from "./helpers.js";

Object.assign(waits, { pauses: [1], help: [1], enough: 40 });
afterEach(() => mock.restoreAll());

test("tells a retracted paper from a sound one", () => {
  const gone = statusOf(item({ title: ["RETRACTED: Moss and rain"], "updated-by": [byDate("correction", "10.1000/c", [2019, 2, 3]), byDate("retraction", "10.1000/r", [2020, 5, 6])] }));
  assert.equal(gone.retracted, true);
  assert.match(gone.told, /^This paper was retracted on 2020-05-06 \(notice DOI 10\.1000\/r\).*"Moss and rain", by Ada and 3 others, was published in Moss Journal in 2018 \(volume 4, issue 2, pages 10-19\).*It was also corrected on 2019-02-03/);
  assert.equal(statusOf(item({ title: ["RETRACTED ARTICLE: Moss and rain"] })).retracted, true);
  assert.match(statusOf(item({})).told, /^This paper has not been retracted: .*no retraction, correction/);
  assert.match(statusOf(item({ "updated-by": [byDate("expression_of_concern", "10.1000/e", [2021, 1, 1])] })).told, /^This paper has not been retracted, but it has been given an expression of concern on 2021-01-01/);
});

test("looks a paper up by title and skips the notices that share it", async () => {
  const rows = [item({ title: ["Retraction: Moss and rain in towns"], DOI: "10.1000/notice" }), item({ title: ["Moss and rain in towns"], DOI: "10.1000/letter", "is-referenced-by-count": 900 }), item({ title: ["RETRACTED: Moss and rain in towns"], DOI: "10.1000/paper" })];
  mockFetch({ "api.crossref.org": (url) => (url.searchParams.has("query.title") ? json({ message: { "total-results": 3, items: rows } }) : json({ message: { ...rows.find(({ DOI }) => url.pathname.endsWith(encodeURIComponent(DOI))), "updated-by": [byDate("retraction", "10.1000/notice", [2020, 5, 6])] } })) });
  const found = await searchPapers({ query: "Moss and rain in towns", question: "Can I still cite this paper?" });
  assert.deepEqual([found.retracted, found.dois], [true, ["10.1000/paper"]]);
});

test("knows which stablecoin questions a price and backing answer", () => {
  const named = (text, question) => stableIn(text, question)?.asset ?? null;
  assert.deepEqual([named("PYUSD"), named("Ethereum GHO (0x40D16FC0246aD3160Ccc09B8D0D3A2cD28aE6C2f)"), named("Tether", "Is it fully backed?"), named("USDC", "Has it lost its peg?")], ["PYUSD", "GHO", "USDT", "USDC"]);
  assert.deepEqual([named("USDC"), named("USDC.e", "Is it backed?"), named("DAI on Avalanche", "Is it backed?"), named("WBTC", "Is it backed?"), named("0x2260fac5e5542a773aa44fbcfedf7c193bc2c599", "Is it backed?")], [null, null, null, null, null]);
});

test("reads a stablecoin's price and supply", async () => {
  const word = (value) => BigInt(value).toString(16).padStart(64, "0");
  const now = Math.floor(Date.now() / 1000);
  const block = { number: "0x10", timestamp: `0x${now.toString(16)}`, hash: `0x${"a".repeat(64)}` };
  const results = [`0x${[1, 98_000_000, now, now, 1].map(word).join("")}`, `0x${word(5_000_000n * 10n ** 18n)}`, `0x${word(18)}`, block];
  mock.method(globalThis, "fetch", async (_, { body }) => json(JSON.parse(body).map(({ id, method, params }) => ({ jsonrpc: "2.0", id, result: method === "eth_getBlockByNumber" ? block : results[{ "0xfeaf968c": 0, "0x18160ddd": 1, "0x313ce567": 2 }[params[0].data]] }))));
  const found = await reserve({ asset: "GHO" });
  assert.deepEqual([found.price_usd, found.peg_held, found.supply, found.attested_reserve], [0.98, false, 5_000_000, null]);
  assert.match(found.answer, /^GHO is off its dollar peg: it trades at \$0\.9800, 2\.00% below \$1/);
});

test("looks at all years when the week names nothing, and skips bylines", async () => {
  const now = Date.UTC(2026, 11, 30);
  const hit = (title, day) => ({ title, url: "https://example.org/a", created_at_i: Date.parse(day) / 1000, points: 9, objectID: "1" });
  mockFetch({
    "hn.algolia.com": (url) => json({ hits: url.searchParams.get("numericFilters").startsWith("created_at_i>0,") ? [hit("Lighthouse keepers of Skye retire after 40 years", "2024-03-02")] : [] }),
    "www.nasa.gov": () => json([{ title: { rendered: "NASA&#8217;s Lantern Probe Ends Its Tour" }, link: "https://www.nasa.gov/x/", date_gmt: "2025-01-02T03:04:05", excerpt: { rendered: "<p>It flew for 77 days [&hellip;]</p>" } }]),
  });
  const table = makeTable(Math.floor(now / 60_000), "", "");
  const older = await findHeadlines({ topic: "Skye lighthouse keepers" }, now, table);
  assert.match(older.answer, /^The best match on Skye lighthouse keepers is an older headline: "Lighthouse keepers of Skye retire/);
  assert.equal((await findHeadlines({ topic: "Skye lighthouse keepers this week" }, now, table)).headlines.length, 0);
  assert.match((await findHeadlines({ topic: "NASA headline about the Lantern probe tour" }, now, table)).answer, /"NASA's Lantern Probe Ends Its Tour" \(NASA, 2025-01-02\)\. It flew for 77 days\.\.\./);
});
