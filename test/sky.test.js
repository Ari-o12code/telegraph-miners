import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { findDates, findMonth, latestYear, longDate } from "../lib/dates.js";
import forecastService from "../miners/forecast/index.js";
import { forecast, waits } from "../miners/forecast/outlook.js";
import { placeIn } from "../miners/forecast/where.js";
import { readWindow } from "../miners/forecast/window.js";
import { readDays, record, waits as recordWaits } from "../miners/history/record.js";
import { along, grade, stormRisk } from "../miners/storms/risk.js";
import { call, get, json, mockFetch } from "./helpers.js";

waits.pauses = [1, 1];
recordWaits.pauses = [1, 1, 1];
afterEach(() => mock.restoreAll());
const NOW = Date.parse("2026-12-29T14:20:00Z");
const HOUR = 3_600_000;

// Forecast hours from midnight on 29 December at a place two hours ahead of UTC.
const hourly = (row = {}) => () => {
  const start = Date.parse("2026-12-29T00:00Z");
  const time = Array.from({ length: 16 * 24 }, (_, i) => new Date(start + i * HOUR).toISOString().slice(0, 16));
  const all = (value) => time.map((_, i) => (typeof value === "function" ? value(i) : value));
  return json({ utc_offset_seconds: 7200, hourly: { time, temperature_2m: all(row.temp ?? 10), precipitation_probability: all(row.chance ?? 5), precipitation: all(row.rain ?? 0), weather_code: all(row.code ?? 1), wind_gusts_10m: all(row.gust ?? 15) } });
};

test("reads the place out of a question", () => {
  const wanted = {
    "Paris, France": ["Paris", "What will the weather be like in Paris tomorrow?"], "Miami, Florida, United States": ["Is there a storm risk in Miami, Florida over the next 48 hours?"], "Storm Lake, Iowa, United States": ["Storm Lake, Iowa"],
    "New Orleans, Louisiana, United States": ["New Orleans on New Year's Eve", "storm risk new orleans"], "New York City, New York, United States": ["temperature in new york yesterday"], "Bath, United Kingdom": ["Will it rain in Bath tomorrow?"],
    "Oklahoma City, Oklahoma, United States": ["What are the odds of thunderstorms in Oklahoma City tonight?"], "Kyoto, Japan": ["May 5 2025 Kyoto Japan"], "Kuala Lumpur, Malaysia": ["I am flying to Kuala Lumpur on Saturday, will there be storms?"], "35.6895, 139.6917": ["forecast for 35.6895, 139.6917 tomorrow"],
  };
  for (const [label, texts] of Object.entries(wanted)) for (const text of texts) assert.equal(placeIn(text).label, label, text);
  assert.throws(() => placeIn("Xanadu Prime"), { status: 422 });
  assert.throws(() => placeIn("Isle of Skye"), { status: 422 });
  assert.throws(() => placeIn("what is the weather tomorrow?"), { status: 400 });
});

test("reads dates, and refuses a day that doesn't exist", () => {
  const year = latestYear("2026-12-29");
  for (const text of ["2025-07-14", "July 14, 2025", "14 July 2025", "the 14th of July 2025", "07/14/2025", "14/07/2025", "20250714", "Monday, July 14th 2025"]) assert.deepEqual(findDates(text, year).dates, ["2025-07-14"], text);
  assert.deepEqual(findDates("Christmas 2024 and Dec 30", year).dates, ["2024-12-25", "2025-12-30"]);
  assert.equal(findDates("2025-02-30", year).wrong, true);
  assert.deepEqual(findMonth("rain in February 2024"), ["2024-02-01", "2024-02-29"]);
  assert.equal(longDate("2025-07-14"), "Mon 14 Jul 2025");
});

test("reads the time a forecast is for", () => {
  const span = (text, hours) => { const { from, to } = readWindow(text, hours, NOW); return [from, to].map((at) => new Date(at).toISOString().slice(5, 13)); };
  assert.deepEqual(span("Paris"), ["12-29T14", "12-30T14"]);
  assert.deepEqual(span("Paris", "72"), ["12-29T14", "01-01T14"]);
  assert.deepEqual(span("Paris tomorrow", "24"), ["12-30T00", "12-31T00"]);
  assert.deepEqual(span("in the next three days"), ["12-29T14", "01-01T14"]);
  assert.deepEqual(span("this weekend"), ["01-02T00", "01-04T00"]);
  assert.deepEqual(span("Thursday morning"), ["12-31T06", "12-31T12"]);
  assert.deepEqual(span("tomorrow night"), ["12-30T18", "12-31T06"]);
  assert.deepEqual(span("Jan 1 to Jan 4"), ["01-01T00", "01-05T00"]);
  assert.throws(() => span("on 2026-12-01"), { status: 422 });
  assert.throws(() => span("on 5 March 2027"), { status: 422 });
});

test("sums up the hours asked about", async () => {
  mockFetch({ "api.open-meteo.com": hourly({ temp: (i) => i % 24, chance: (i) => (i === 40 ? 80 : 10), rain: (i) => (i === 40 ? 2.5 : 0), code: (i) => (i === 40 ? 63 : 2), gust: 31 }) });
  const day = await forecast({ location: "Berlin", question: "Berlin tomorrow" }, NOW);
  assert.deepEqual([day.temp_max_c, day.temp_min_c, day.precipitation_probability_pct, day.condition, day.precipitation_mm, day.when], [23, 0, 80, "rain", 2.5, "tomorrow (Wed 30 Dec 2026)"]);
  assert.equal(day.answer, "Forecast for Berlin, Germany, tomorrow (Wed 30 Dec 2026): high of 23°C (73°F), low of 0°C (32°F), 80% peak chance of precipitation, rain. Expected precipitation is 2.5 mm and the strongest gust is 31 km/h. Source: Open-Meteo.");
  const next = await forecast({ location: "Berlin", window_hours: "6" }, NOW);
  assert.deepEqual([next.from_local, next.temp_max_c, next.condition], ["2026-12-29T16:00", 21, "partly cloudy"]);
});

test("tells a caller what it can't do, and reads the question when the place isn't enough", async () => {
  mockFetch({ "api.open-meteo.com": hourly() });
  assert.equal((await call(forecastService, get("/v1/forecast?location=zzz&question=Will%20it%20rain%20in%20Accra%20tomorrow%3F"))).body.location, "Accra, Ghana");
  assert.deepEqual([(await call(forecastService, get("/v1/forecast?location=Zzyzxville"))).body.code, (await call(forecastService, get("/v1/forecast"))).status], ["not_covered", 400]);
  mock.restoreAll();
  mockFetch({ "api.open-meteo.com": () => json({ hourly: {} }) });
  assert.equal((await call(forecastService, get("/v1/forecast?location=Osaka"))).status, 503);
});

test("grades a storm by its worst hazard", async () => {
  assert.deepEqual([along([[0, 0], [10, 1]], 5), along([[0, 0], [10, 1]], -1), along([[0, 0], [10, 1]], 99)], [0.5, 0, 1]);
  assert.deepEqual([0.1, 0.25, 0.5, 0.75].map(grade), ["low", "moderate", "high", "severe"]);
  mockFetch({ "api.open-meteo.com": hourly() });
  const calm = await stormRisk({ location: "Berlin" }, NOW);
  assert.deepEqual([calm.risk_level, calm.peak_gust_kmh, calm.precipitation_mm, calm.official_alerts], ["low", 15, 0, null]);
  mock.restoreAll();
  mockFetch({ "api.open-meteo.com": hourly({ gust: 125, rain: 4, code: 95 }) });
  const wild = await stormRisk({ location: "Manila" }, NOW);
  assert.deepEqual([wild.risk_level, wild.risk_score, wild.precipitation_mm, wild.thunderstorms_expected], ["severe", 1, 96, true]);
});

test("adds US warnings in force, and only storm ones", async () => {
  const alert = (event, severity, status = "Actual") => ({ properties: { event, severity, status } });
  mockFetch({ "api.open-meteo.com": hourly(), "api.weather.gov": () => json({ features: [alert("Tornado Warning", "Extreme"), alert("Heat Advisory", "Severe"), alert("Flood Watch", "Severe", "Test")] }) });
  const found = await stormRisk({ location: "Tulsa, Oklahoma" }, NOW);
  assert.deepEqual([found.official_alerts, found.risk_level], [["Tornado Warning"], "severe"]);
  mock.restoreAll();
  mockFetch({ "api.open-meteo.com": hourly(), "api.weather.gov": () => json({}, 500) });
  assert.deepEqual([(await stormRisk({ location: "Tulsa, Oklahoma" }, NOW)).official_alerts, (await stormRisk({ location: "Tulsa, Oklahoma" }, NOW)).source], [null, "Open-Meteo"]);
});

const daily = (rows) => () => json({ daily: { time: rows.map((_, i) => `2025-07-1${i}`), temperature_2m_max: rows.map(([high]) => high), temperature_2m_min: rows.map(([, low]) => low), precipitation_sum: rows.map(([, , rain]) => rain), weather_code: rows.map(([, , , code]) => code), wind_gusts_10m_max: rows.map(() => 40.4) } });

test("reads one past day, or several", async () => {
  mockFetch({ "archive-api.open-meteo.com": daily([[31.24, 18, 0.4, 51]]) });
  const day = await record({ location: "Rome", date: "2025-07-14" }, NOW);
  assert.deepEqual([day.location, day.date, day.temp_max_c, day.temp_min_c, day.precipitation_mm, day.condition], ["Rome, Italy", "2025-07-14", 31.2, 18, 0.4, "light drizzle"]);
  mock.restoreAll();
  mockFetch({ "archive-api.open-meteo.com": daily([[30, 20, 1, 3], [35, 17, 2.5, 61]]) });
  const several = await record({ location: "Rome", date: "2025-07-10 to 2025-07-11" }, NOW);
  assert.deepEqual([several.temp_max_c, several.temp_min_c, several.precipitation_mm, several.end_date], [35, 17, 3.5, "2025-07-11"]);
});

test("asks the other record when one has nothing, starting with the one that fits the day", async () => {
  const calls = mockFetch({ "archive-api.open-meteo.com": daily([[null, null, null, null]]), "historical-forecast-api.open-meteo.com": daily([[9, 2, 0, 0]]), "api.open-meteo.com": daily([[8, 2, 0, 0]]) });
  assert.equal((await record({ location: "Rome", date: "2025-07-14" }, NOW)).temp_max_c, 9);
  assert.equal(calls[0].hostname, "archive-api.open-meteo.com");
  calls.length = 0;
  await record({ location: "Rome", date: "yesterday" }, NOW);
  assert.deepEqual(calls.map(({ hostname, searchParams }) => [hostname, searchParams.get("start_date")]), [["api.open-meteo.com", "2026-12-28"]]);
  await assert.rejects(record({ location: "Rome", date: "1999-07-14" }, NOW), { status: 503 });
});

test("refuses days with no record", () => {
  assert.deepEqual(readDays("last week", NOW), { first: "2026-12-21", last: "2026-12-27" });
  assert.deepEqual(readDays("last Friday", NOW), { first: "2026-12-25", last: "2026-12-25" });
  assert.throws(() => readDays("2027-03-01", NOW), { status: 422 });
  assert.throws(() => readDays("1939-05-05", NOW), { status: 422 });
  assert.throws(() => readDays("2025-02-30", NOW), { status: 400 });
  assert.throws(() => readDays("some day", NOW), { status: 400 });
});
