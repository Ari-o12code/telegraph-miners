import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { isStudentLoan, studentLoan } from "../miners/rates/loans.js";
import { readYear, spanOf } from "../miners/rates/when.js";
import { matchRate } from "../miners/rates/match.js";
import { quote } from "../miners/rates/rates.js";
import { SOURCES, parseH15, parseNyFed, parsePmms } from "../miners/rates/sources.js";
import service from "../miners/rates/index.js";
import { H15, NYFED, PMMS, RATES_PAST } from "./fixtures/upstreams.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const NOW = Date.parse("2026-12-22T20:00:00Z");
const good = {
  "www.federalreserve.gov": () => new Response(H15),
  "www.freddiemac.com": () => new Response(PMMS),
  "markets.newyorkfed.org": () => json(NYFED),
};
const load = (key) => SOURCES[key].load();
const fresh = (key, run) => run();
const ask = (text) => quote(text, load, fresh, NOW);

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
  for (const [text, series] of Object.entries(cases)) assert.equal(matchRate(text, NOW).series, series, text);
});

test("refuses instead of giving a near match", () => {
  for (const text of [
    "UK prime rate", "Canadian prime rate", "ECB deposit rate", "30-year FHA mortgage", "jumbo 30-year mortgage", "5/1 ARM mortgage",
    "average credit card rate", "60-month auto loan rate", "personal loan rate", "mortgage rate", "Treasury yield", "federal funds target range",
    "prime rate in 2019", "SOFR on Nov 5", "10-year Treasury yield last month", "prime rate and SOFR", "2-year and 10-year Treasury", "3-month Term SOFR",
    "3-month Treasury bill secondary market rate", "banana", "LIBOR",
      "SOFR on 2025-02-30", "SOFR on 2027-03-01", "SOFR on 03/04/2025", "SOFR in March 2025", "SOFR on 2025-03-04 and 2025-03-05", "10-year Treasury yield a year ago",
    "average yield on Treasury bills", "savings bond interest rate", "Treasury floating rate note rate", "average interest rate on 10-year Treasury notes", "weekly average SOFR for the week ending 2026-12-16",
  ]) assert.throws(() => matchRate(text, NOW), { status: 422 }, text);
});

test("reads H.15 by section, so a T-bill is never taken for a constant maturity", () => {
  const series = parseH15(H15);
  assert.deepEqual(series.prime, { value: 7.25, date: "2026-12-21", days: { "2026-12-15": 7.25, "2026-12-16": 7.25, "2026-12-21": 7.25 } });
  assert.deepEqual([series["cmt_3-month"].value, series["cmt_3-month"].date], [4.45, "2026-12-21"]);
  assert.equal(series["cmt_10-year"].value, 5.02);
  assert.equal(series["tips_10-year"].value, 2.87);
  assert.equal(series.discount.value, 4.25);
});

test("a missing latest day falls back to the last published day, with its own date", () => {
  const { value, date } = parseH15(H15)["cmt_30-year"];
  assert.deepEqual({ value, date }, { value: 5.3, date: "2026-12-16" });
});

test("reads a week with a holiday, when most rows leave one day blank", () => {
  const holiday = H15.replace(/<td>7\.25<\/td><\/tr>/, "<td>&nbsp;&nbsp;</td></tr>").replace("<td>5.02</td>", "<td>&nbsp;&nbsp;</td>");
  const series = parseH15(holiday);
  assert.deepEqual([series.prime.value, series.prime.date], [7.25, "2026-12-16"]);
  assert.deepEqual([series["cmt_10-year"].value, series["cmt_10-year"].date], [4.9, "2026-12-16"]);
  assert.equal(series["tips_10-year"].value, 2.87);
  assert.equal(series.discount.value, 4.25);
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
  const prime = await quote("the US bank prime loan rate", load, fresh, NOW);
  assert.equal(prime.rate_pct, 7.25);
  assert.equal(prime.answer, "7.25%. The US bank prime loan rate was 7.25% (725 basis points) as of Dec 21, 2026, from Federal Reserve H.15.");
  assert.deepEqual([(await quote("Freddie Mac 30-year fixed mortgage average", load, fresh, NOW)).rate_pct, (await quote("15-year mortgage", load, fresh, NOW)).rate_pct], [7.15, 6.55]);
  assert.equal((await quote("SOFR", load, fresh, NOW)).rate_pct, 4.17);
  assert.match((await quote("90-day average SOFR", load, fresh, NOW)).answer, /^3\.9642%/);
});

test("won't call an old value current", async () => {
  mockFetch(good);
  await assert.rejects(quote("prime rate", load, fresh, Date.parse("2027-01-15")), { status: 503 });
});

test("the endpoint reports a dead source as 503 and says plainly when a rate is unknown", async () => {
  mockFetch({});
  assert.equal((await call(service, get("/v1/rate?rate=SOFR"))).status, 503);
  const { status, body } = await call(service, get("/v1/rate?rate=payday%20loan%20rate"));
  assert.deepEqual([status, body.code, body.in_scope, body.found], [200, "not_covered", false, false]);
});

test("reads one exact date or month, however it is written", () => {
  for (const text of ["SOFR on 2025-03-04", "SOFR for March 4, 2025", "SOFR, 4 March 2025", "what was sofr on Mar. 4th, 2025?"]) {
    assert.deepEqual(matchRate(text, NOW), { series: "sofr", date: "2025-03-04", month: undefined, weekly: undefined }, text);
  }
  assert.equal(matchRate("SOFR on 13/03/2025", NOW).date, "2025-03-13");
  assert.equal(matchRate("average interest rate on Treasury bills in June 2025", NOW).month, "2025-06");
  assert.equal(matchRate("30-year mortgage average, week ending 2025-03-06", NOW).weekly, "ending");
});

test("names the Treasury's own security types", () => {
  const cases = {
    "average interest rate on Treasury bills": "debt_bills", "average rate the US pays on Treasury notes": "debt_notes", "average interest rate on total marketable debt": "debt_marketable",
    "average interest rate on non-marketable securities": "debt_nonmarketable", "average interest rate on interest-bearing debt": "debt_total", "average interest rate on TIPS": "debt_tips",
    "average interest rate on Treasury floating rate notes": "debt_frn", "average interest rate on US savings bonds": "debt_savings",
  };
  for (const [text, series] of Object.entries(cases)) assert.equal(matchRate(text, NOW).series, series, text);
});

test("answers for a past day from the right column and row", async () => {
  mockFetch(RATES_PAST);
  const cases = [
    ["10-year Treasury yield on 2020-03-05", 0.92, "2020-03-05"],
    ["10-year TIPS yield on March 5, 2020", -0.48, "2020-03-05"],
    ["10-year Treasury yield on 2020-03-08", 0.74, "2020-03-06"],
    ["30-year mortgage rate on 2021-01-07", 2.65, "2021-01-07"],
    ["15-year mortgage rate, week of 2021-01-05", 2.16, "2021-01-07"],
    ["SOFR on 2025-03-04", 4.33, "2025-03-04"],
    ["fed funds target upper limit on 2025-03-04", 4.5, "2025-03-04"],
    ["average interest rate on Treasury bills in June 2025", 4.306, "2025-06-30"],
    ["average interest rate on Treasury notes on 2025-07-15", 3.048, "2025-06-30"],
  ];
  for (const [text, value, date] of cases) {
    const got = await ask(text);
    assert.deepEqual([got.rate_pct, got.as_of], [value, date], text);
  }
  assert.match((await ask("10-year Treasury yield on 2020-03-08")).answer, /Nothing was published for Mar 8, 2020/);
  assert.equal((await ask("average interest rate on Treasury bills in June 2025")).answer.slice(0, 7), "4.306%.");
});

test("a past prime rate comes from the week it was in, and a week it changed in is refused", async () => {
  mockFetch(RATES_PAST);
  assert.equal((await ask("prime rate on 2020-02-24")).rate_pct, 4.75);
  await assert.rejects(ask("prime rate on 2020-03-02"), { status: 404, message: /changed during the week ending 2020-03-04/ });
  const week = await ask("prime rate, weekly average, week ending 2020-03-04");
  assert.deepEqual([week.rate_pct, week.period], [4.68, "weekly average"]);
  assert.equal((await ask("weekly fed funds rate, week of 2020-03-02")).rate_pct, 1.45);
  await assert.rejects(ask("prime rate, week ending 2020-03-06"), { status: 404, message: /2020-03-04 or 2020-03-11/ });
  assert.equal((await ask("prime rate on 2026-12-16")).rate_pct, 7.25);
});

test("a date with nothing published is said, never filled in", async () => {
  mockFetch(RATES_PAST);
  for (const text of ["10-year Treasury yield on 2020-06-01", "SOFR on 2015-01-05", "30-year mortgage rate on 1965-01-07", "average interest rate on Treasury bills in November 2026"]) {
    await assert.rejects(ask(text), { status: 404 }, text);
  }
});

test("long and hostile questions are refused quickly", () => {
  const started = performance.now();
  for (const text of ["2".repeat(500), "1 march ".repeat(60), "week ".repeat(100), "10-".repeat(160), "average ".repeat(62), "savings inflation".repeat(29)]) assert.throws(() => matchRate(text, NOW), { status: 422 });
  assert.ok(performance.now() - started < 100);
});

test("quarters are read as three months, and a school year picks the student loan rate", () => {
  assert.equal(readYear("car loan rate in the third quarter of 2023", NOW).year, "2023-Q3");
  assert.equal(readYear("10-year treasury yield q1 2024", NOW).year, "2024-Q1");
  assert.deepEqual(spanOf("2023-Q3"), ["2023-07-01", "2023-09-30"]);
  assert.deepEqual(spanOf("2024"), ["2024-01-01", "2024-12-31"]);
  assert.ok(isStudentLoan("interest rate on federal direct undergraduate loans for 2023-24"));
  assert.match(studentLoan("interest rate on federal direct undergraduate loans for 2023-24", NOW).answer, /^5\.50%/);
});
