import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { asxShare, readAsk, session, tidyName } from "../miners/asx/share.js";
import { holderCount } from "../miners/holders/holders.js";
import { priority, triage } from "../miners/triage/triage.js";
import { json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const NOW = Date.parse("2026-12-29T18:00:00Z");

test("finds the ASX code in a question", () => {
  assert.deepEqual(["BHP", "bhp", "cba.ax", "ASX: WOW", "What is Telstra trading at?", "Xero (XRO) price", "$FMG", "price of WTC on the ASX"].map((text) => readAsk(text).code), ["BHP", "BHP", "CBA", "WOW", "TLS", "XRO", "FMG", "WTC"]);
  assert.deepEqual(readAsk("What is the share price of Sandfire Resources?"), { code: null, name: "sandfire resources" });
  assert.equal(tidyName("COMMONWEALTH BANK OF AUSTRALIA."), "Commonwealth Bank of Australia");
});

test("knows when the exchange is open in Sydney", () => {
  assert.deepEqual(["2026-12-29T23:30:00Z", "2026-12-29T18:00:00Z", "2026-12-27T01:00:00Z"].map((at) => session(Date.parse(at))), [true, false, false]);
});

test("gives the ASX price, or Yahoo's when ASX is down", async () => {
  const chart = json({ chart: { result: [{ meta: { currency: "AUD", longName: "BHP Group Limited", regularMarketPrice: 58.42, regularMarketTime: 1798521148 } }] } });
  mockFetch({ "asx.api.markitdigital.com": () => json({ data: { symbol: "BHP", displayName: "BHP GROUP LIMITED", priceLast: 58.42, priceChangePercent: -0.409 } }), "query1.finance.yahoo.com": () => chart.clone() });
  const found = await asxShare({ ticker: "BHP" }, NOW);
  assert.deepEqual([found.price_aud, found.source, found.market_open], [58.42, "ASX", false]);
  assert.match(found.answer, /^A\$58\.42\. That is the last price of one BHP Group Limited share \(ASX: BHP\), down 0\.41% on the day/);
  mockFetch({ "asx.api.markitdigital.com": () => new Response("", { status: 403 }), "query1.finance.yahoo.com": () => chart.clone() });
  assert.equal((await asxShare({ ticker: "BHP" }, NOW)).source, "Yahoo Finance");
});

test("counts holders and names the source", async () => {
  mockFetch({ "api.ethplorer.io": () => json({ holdersCount: 383_000, symbol: "UNI", name: "Uniswap", lastUpdated: 1798569242 }), "api.geckoterminal.com": () => new Response("", { status: 404 }) });
  const found = await holderCount({ token: "UNI", chain: "Ethereum" }, NOW);
  assert.deepEqual([found.holders_count, found.token_symbol, found.chain], [383_000, "UNI", "Ethereum"]);
  assert.match(found.answer, /^383,000 addresses hold UNI on Ethereum, counted by Ethplorer/);
});

test("puts known attacks first, then the odds and the score", () => {
  assert.deepEqual([{ score: 5, exploited: true, odds: 0 }, { score: 9.8, odds: 0.5 }, { score: 9.8, odds: 0 }, { score: 7.5, odds: 0 }, { score: 4, odds: 0 }, { score: null, odds: 0 }].map((one) => priority(one)[0]), ["critical", "critical", "high", "medium", "low", "unknown"]);
});

test("triages from the score alone when the other lists are down", async () => {
  mockFetch({
    "services.nvd.nist.gov": () => json({ vulnerabilities: [{ cve: { id: "CVE-2030-1111", metrics: { cvssMetricV31: [{ type: "Primary", source: "nvd@nist.gov", cvssData: { baseScore: 7.2, version: "3.1", vectorString: "CVSS:3.1/AV:N" } }] } } }] }),
    "api.first.org": () => new Response("", { status: 500 }), "www.cisa.gov": () => new Response("", { status: 500 }),
  });
  const found = await triage("CVE-2030-1111");
  assert.deepEqual([found.cvss_base_score, found.priority, found.known_exploited, found.epss], [7.2, "medium", null, null]);
});
