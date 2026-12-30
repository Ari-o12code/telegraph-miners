import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { parseIndicator, parsePlace, parseYear, readIndicator } from "../miners/economy/indicator.js";
import service from "../miners/economy/index.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const NOW = Date.parse("2026-12-22T20:00:00Z");
const fresh = (key, run) => run();
const row = (date, value, id = "SL.UEM.TOTL.ZS") => ({ indicator: { id }, date, value });
const bank = { "api.worldbank.org": () => json([{ page: 1, total: 4, lastupdated: "2026-12-10" }, [row("2025", null), row("2024", 3.014), row("2023", 3.075), row("2022", 9.9, "OTHER")]]) };
const ask = (indicator, country, year) => readIndicator({ indicator, country, year }, fresh, NOW);

test("maps words to one yearly series", () => {
  const cases = { "unemployment rate": "SL.UEM.TOTL.ZS", "Unemployment, total (% of total labor force)": "SL.UEM.TOTL.ZS", "jobless rate": "SL.UEM.TOTL.ZS", "female unemployment": "SL.UEM.TOTL.FE.ZS", "monthly unemployment rate": "SL.UEM.TOTL.ZS", "youth unemployment": "SL.UEM.1524.ZS", "CPI inflation": "FP.CPI.TOTL.ZG", "real GDP growth": "NY.GDP.MKTP.KD.ZG", "GDP per capita growth": "NY.GDP.PCAP.KD.ZG", population: "SP.POP.TOTL", "nominal GDP": "NY.GDP.MKTP.CD", "GDP per capita, PPP": "NY.GDP.PCAP.PP.CD", "exports as a share of GDP": "NE.EXP.GNFS.ZS", "NE.IMP.GNFS.CD": "NE.IMP.GNFS.CD" };
  for (const [text, id] of Object.entries(cases)) assert.equal(parseIndicator(text).id, id, text);
  for (const text of ["employment rate", "core inflation", "quarterly GDP", "unemployment and inflation", "policy rate"]) assert.throws(() => parseIndicator(text), { status: 422 }, text);
});

test("reads countries by name or code, and refuses the rest", () => {
  const cases = { Nigeria: "NG", NGA: "NG", usa: "US", "United Kingdom": "GB", "South Korea": "KR", "Côte d'Ivoire": "CI", World: "WLD", "euro area": "EMU" };
  for (const [text, code] of Object.entries(cases)) assert.equal(parsePlace(text).code, code, text);
  for (const text of ["Atlantis", "../../v1", "constructor", "Paris"]) assert.throws(() => parsePlace(text), { status: 400 }, text);
});

test("checks the year", () => {
  assert.equal(parseYear("2024", NOW), 2024);
  assert.equal(parseYear("latest", NOW), null);
  for (const year of ["1959", "2027", "24", "2024.5", "last year"]) assert.throws(() => parseYear(year, NOW), { status: 400 }, year);
});

test("answers for a year, and for the latest one with a value", async () => {
  mockFetch(bank);
  const past = await ask("unemployment rate", "Nigeria", "2023");
  assert.deepEqual([past.rate_pct, past.year, past.country], [3.075, 2023, "Nigeria"]);
  const latest = await ask("unemployment rate", "Nigeria");
  assert.deepEqual([latest.rate_pct, latest.year], [3.014, 2024]);
  assert.match(latest.answer, /^3\.014%\. .*the latest year published/);
});

test("says when there is no value, and never fills the gap", async () => {
  mockFetch(bank);
  await assert.rejects(ask("unemployment rate", "Nigeria", "2025"), { status: 404 });
  await assert.rejects(ask("unemployment rate", "Nigeria", "2022"), { status: 404 });
  mock.restoreAll();
  mockFetch({ "api.worldbank.org": () => json([{ message: [{ id: "120", key: "Invalid value" }] }]) });
  await assert.rejects(ask("unemployment rate", "Nigeria", "2023"), { status: 404 });
  mock.restoreAll();
  mockFetch({ "api.worldbank.org": () => json({ odd: true }) });
  await assert.rejects(ask("unemployment rate", "Nigeria", "2023"), { status: 503 });
});

test("answers over HTTP, with a number or text for the year", async () => {
  const calls = mockFetch(bank);
  const first = await call(service, get("/v1/indicator?indicator=unemployment%20rate&country=Ghana&year=2024"));
  assert.deepEqual([first.status, first.body.rate_pct], [200, 3.014]);
  const post = new Request("https://miner.test/v1/indicator", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ indicator: "unemployment rate", country: "Ghana", year: 2023 }) });
  assert.equal((await call(service, post)).body.rate_pct, 3.075);
  assert.equal(calls.length, 1);
  assert.equal((await call(service, get("/v1/indicator?country=Ghana"))).status, 400);
});

test("gives a sum of money in words and in full, not as a percentage", async () => {
  mockFetch({ "api.worldbank.org": () => json([{ page: 1, total: 1, lastupdated: "2026-12-10" }, [row("2021", -1234567890123, "NE.RSB.GNFS.CD"), row("2020", 987654321, "NE.RSB.GNFS.CD")]]) });
  const found = await ask("trade balance", "Chile", "2021");
  assert.deepEqual([found.rate_pct, found.unit], [null, "US dollars"]);
  assert.match(found.answer, /^-\$1\.23 trillion\. The trade balance in goods and services in Chile was -\$1\.23 trillion \(-1,234,567,890,123\) in 2021/);
});

test("gives the year before for comparison", async () => {
  mockFetch({ "api.worldbank.org": () => json([{ page: 1, total: 1, lastupdated: "2026-12-10" }, [row("2021", 5.25, "FP.CPI.TOTL.ZG"), row("2020", 4.5, "FP.CPI.TOTL.ZG")]]) });
  assert.match((await ask("inflation rate", "Chile", "2021")).answer, /^5\.25%\. .* In 2020 it was 4\.5%\.$/);
});
