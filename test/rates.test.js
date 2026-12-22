import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { matchRate } from "../miners/rates/match.js";
import { quote } from "../miners/rates/rates.js";
import { SOURCES, parseH15, parseNyFed, parsePmms } from "../miners/rates/sources.js";
import service from "../miners/rates/index.js";
import { H15, NYFED, PMMS } from "./fixtures/upstreams.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const NOW = Date.parse("2026-12-22T20:00:00Z");
const good = {
  "www.federalreserve.gov": () => new Response(H15),
  "www.freddiemac.com": () => new Response(PMMS),
  "markets.newyorkfed.org": () => json(NYFED),
};
const load = (key) => SOURCES[key].load();

test("maps the words people use to the right series", () => {
  const cases = {
    "the US bank prime loan rate": "prime",
    "WSJ prime rate": "prime",
    "the Freddie Mac 30-year fixed mortgage average (latest weekly PMMS)": "pmms30",
    "30 yr fixed mortgage rate": "pmms30",
    "15‑year fixed-rate mortgage": "pmms15",
    MORTGAGE30US: "pmms30",
    SOFR: "sofr",
    "30-day average SOFR": "sofr_30d",
    "effective federal funds rate": "effr",
    "upper bound of the fed funds target range": "target_upper",
    "10-year Treasury yield": "cmt_10-year",
    DGS10: "cmt_10-year",
    "ten year treasury note": "cmt_10-year",
    "3-month Treasury constant maturity": "cmt_3-month",
    "10-year TIPS yield": "tips_10-year",
    "discount window primary credit": "discount",
    OBFR: "obfr",
  };
  for (const [text, series] of Object.entries(cases)) assert.equal(matchRate(text).series, series, text);
});

test("refuses instead of giving a near match", () => {
  for (const text of [
    "UK prime rate", "Canadian prime rate", "ECB deposit rate", "30-year FHA mortgage", "jumbo 30-year mortgage", "5/1 ARM mortgage",
    "average credit card rate", "60-month auto loan rate", "personal loan rate", "mortgage rate", "Treasury yield", "federal funds target range",
    "prime rate in 2019", "SOFR on Nov 5", "10-year Treasury yield last month", "prime rate and SOFR", "2-year and 10-year Treasury", "3-month Term SOFR",
    "3-month Treasury bill secondary market rate", "banana", "LIBOR",
  ]) assert.throws(() => matchRate(text), { status: 422 }, text);
});

test("reads H.15 by section, so a T-bill is never taken for a constant maturity", () => {
  const series = parseH15(H15);
  assert.deepEqual(series.prime, { value: 7.25, date: "2026-12-21" });
  assert.deepEqual(series["cmt_3-month"], { value: 4.45, date: "2026-12-21" });
  assert.equal(series["cmt_10-year"].value, 5.02);
  assert.equal(series["tips_10-year"].value, 2.87);
  assert.equal(series.discount.value, 4.25);
});

test("a missing latest day falls back to the last published day, with its own date", () => {
  assert.deepEqual(parseH15(H15)["cmt_30-year"], { value: 5.3, date: "2026-12-16" });
});

test("a changed source page is an error, never a wrong number", () => {
  assert.throws(() => parseH15("<html>maintenance</html>"), { status: 503 });
  assert.throws(() => parseH15(H15.replace("Bank prime loan", "Prime")), { status: 503 });
  assert.throws(() => parsePmms("a,b\n1,2"), { status: 503 });
  assert.throws(() => parseNyFed({}), { status: 503 });
  assert.throws(() => parseNyFed(null), { status: 503 });
});

test("quotes percent with its date and source", async () => {
  mockFetch(good);
  const prime = await quote("the US bank prime loan rate", load, NOW);
  assert.equal(prime.rate_pct, 7.25);
  assert.equal(prime.answer, "7.25%. The US bank prime loan rate was 7.25% as of Dec 21, 2026, from Federal Reserve H.15.");
  assert.deepEqual([(await quote("Freddie Mac 30-year fixed mortgage average", load, NOW)).rate_pct, (await quote("15-year mortgage", load, NOW)).rate_pct], [7.15, 6.55]);
  assert.equal((await quote("SOFR", load, NOW)).rate_pct, 4.17);
  assert.match((await quote("90-day average SOFR", load, NOW)).answer, /^3\.9642%/);
});

test("won't call an old value current", async () => {
  mockFetch(good);
  await assert.rejects(quote("prime rate", load, Date.parse("2027-01-15")), { status: 503 });
});

test("the endpoint reports a dead source as 503 and an unknown rate as 422", async () => {
  mockFetch({});
  assert.equal((await call(service, get("/v1/rate?rate=SOFR"))).status, 503);
  assert.equal((await call(service, get("/v1/rate?rate=UK%20prime"))).status, 422);
});
