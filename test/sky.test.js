import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { findDates, findMonth, latestYear, longDate } from "../lib/dates.js";
import forecastService from "../miners/forecast/index.js";
import { forecast, waits } from "../miners/forecast/outlook.js";
import { placeIn } from "../miners/forecast/where.js";
import { readWindow } from "../miners/forecast/window.js";
import { readClaim } from "../miners/history/claim.js";
import { judge } from "../miners/history/verdict.js";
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
  return json({ utc_offset_seconds: 7200, hourly: { time, temperature_2m: all(row.temp ?? 10), precipitation_probability: all(row.chance ?? 5), precipitation: all(row.rain ?? 0), weather_code: all(row.code ?? 1), wind_gusts_10m: all(row.gust ?? 15), wind_speed_10m: all(row.wind ?? 8) } });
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

test("reads a forecast time that has passed", () => {
  const span = (text, hours) => { const { from, to } = readWindow(text, hours, NOW, { past: true, offsetMs: 2 * HOUR }); return [from, to].map((at) => new Date(at).toISOString().slice(0, 13)); };
  assert.deepEqual(span("on 2026-12-01"), ["2026-12-01T00", "2026-12-02T00"]);
  assert.deepEqual(span("yesterday"), ["2026-12-28T00", "2026-12-29T00"]);
  assert.deepEqual(span("Accra on Dec 20"), ["2026-12-20T00", "2026-12-21T00"]);
  assert.deepEqual(span("Accra on Jan 3"), ["2027-01-03T00", "2027-01-04T00"]);
  assert.deepEqual(span("three days from 2026-10-04"), ["2026-10-04T00", "2026-10-07T00"]);
  assert.deepEqual(span("on 2026-10-04", "48"), ["2026-10-04T00", "2026-10-06T00"]);
  assert.deepEqual(span("forecast issued 2026-10-04 06:00 UTC for the next 36 hours"), ["2026-10-04T08", "2026-10-05T20"]);
  assert.deepEqual(span("10-04 06:00 to 10-05 05:00 UTC"), ["2026-10-04T08", "2026-10-05T08"]);
  assert.deepEqual(span("the next 12 hours"), ["2026-12-29T14", "2026-12-30T02"]);
  assert.throws(() => span("on 2021-12-01"), { status: 422 });
});

test("sums up the hours asked about", async () => {
  mockFetch({ "api.open-meteo.com": hourly({ temp: (i) => i % 24, chance: (i) => (i === 40 ? 80 : 10), rain: (i) => (i === 40 ? 2.5 : 0), code: (i) => (i === 40 ? 63 : 2), gust: 31 }) });
  const day = await forecast({ location: "Berlin", question: "Berlin tomorrow" }, NOW);
  assert.deepEqual([day.temp_max_c, day.temp_min_c, day.precipitation_probability_pct, day.condition, day.precipitation_mm, day.when], [23, 0, 80, "rain", 2.5, "tomorrow (Wed 30 Dec 2026)"]);
  assert.equal(day.answer, "Forecast for Berlin, Germany, tomorrow (Wed 30 Dec 2026): high of 23°C (73°F), low of 0°C (32°F), 80% peak chance of precipitation, rain. Total precipitation is 2.5 mm, and the strongest wind is 8 km/h and the strongest gust is 31 km/h. Source: Open-Meteo.");
  const next = await forecast({ location: "Berlin", window_hours: "6" }, NOW);
  assert.deepEqual([next.from_local, next.temp_max_c, next.condition], ["2026-12-29T16:00", 21, "partly cloudy"]);
});

test("gives the forecast made for a day gone by, and each day of several", async () => {
  const old = (url) => {
    const first = Date.parse(`${url.searchParams.get("start_date")}T00:00Z`);
    const time = Array.from({ length: (Date.parse(`${url.searchParams.get("end_date")}T00:00Z`) - first) / HOUR + 24 }, (_, i) => new Date(first + i * HOUR).toISOString().slice(0, 16));
    const all = (value) => time.map(() => value);
    return json({ utc_offset_seconds: 7200, hourly: { time, temperature_2m: time.map((_, i) => 5 + Math.floor(i / 24)), precipitation_probability: all(null), precipitation: all(0.1), weather_code: all(3), wind_gusts_10m: all(22), wind_speed_10m: all(12) } });
  };
  mockFetch({ "api.open-meteo.com": hourly(), "historical-forecast-api.open-meteo.com": old });
  const past = await forecast({ location: "Berlin", question: "What was the forecast for Berlin for 2026-11-10 and 2026-11-11?" }, NOW);
  assert.deepEqual([past.temp_max_c, past.temp_min_c, past.precipitation_mm, past.precipitation_probability_pct], [6, 5, 4.8, null]);
  assert.match(past.answer, /^Archived forecast for Berlin.*By day: Tue 10 Nov 2026, high 5°C, low 5°C, 2\.4 mm; Wed 11 Nov 2026, high 6°C/);
  const across = await forecast({ location: "Berlin", question: "Berlin from 2026-12-28 to 2026-12-30" }, NOW);
  assert.deepEqual([across.temp_max_c, across.temp_min_c], [10, 5]);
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

test("reads the forecast a question states, and how close it had to be", () => {
  const claim = (text) => { const { rule, ...rest } = readClaim(text) ?? { rule: {} }; return [Object.fromEntries(Object.entries(rest).map(([name, value]) => [name, typeof value === "number" ? Math.round(value * 10) / 10 : value])), rule.temp === undefined ? null : Math.round(rule.temp * 10) / 10, rule.wetAt ?? null]; };
  assert.deepEqual(claim("Did the forecast for Leeds on 2025-05-03 (high 18 °C, low 7 °C, no rain) come true?"), [{ high: 18, low: 7, wet: false }, null, null]);
  assert.deepEqual(claim("The app said 88°F and 0.25 inches of rain for Tampa on July 9, 2025. Was it right, within 3°F?"), [{ rain: 6.4, high: 31.1 }, 1.7, null]);
  assert.deepEqual(claim("a forecast for Oslo called for a low of -6 and a high of 2. How close was it?"), [{ low: -6, high: 2 }, null, null]);
  assert.deepEqual(claim("Verify: max 27.5C min 14C rain 3 mm, tolerance ±1.5 °C, wet or dry at 0.5 mm"), [{ rain: 3, high: 27.5, low: 14 }, 1.5, 0.5]);
  assert.deepEqual(claim("Forecast for Quito: between 9 and 21 °C with 5 mm of rain."), [{ rain: 5, high: 21, low: 9 }, null, null]);
  assert.deepEqual(claim("Was the predicted high of 25 °C with showers for Lyon accurate?"), [{ high: 25, wet: true }, null, null]);
  assert.deepEqual(claim("forecast tmax=18.7, tmin=9.2, precipitation_sum=1.4 for Lille; verify"), [{ high: 18.7, low: 9.2, rain: 1.4 }, null, null]);
  assert.deepEqual(claim("Forecast of 25C for Nice; I count it a hit at plus or minus 1.5 degrees."), [{ high: 25 }, 1.5, null]);
  assert.deepEqual(readClaim("Check the heatwave call for Seville, 43C or hotter.").limit, { name: "high", over: true, at: 43 });
  assert.equal(readClaim("Give the error of a 14.2°C forecast. Do not assume a tolerance.").rule.none, true);
  for (const text of ["What was the high and low in Dakar on 2025-11-02?", "How much rain fell in Leeds, and how hot was it?", "Was it above 30 °C in Lagos on 2025-03-03?"]) assert.equal(readClaim(text), null, text);
});

test("holds a stated forecast against the record", async () => {
  mockFetch({ "archive-api.open-meteo.com": daily([[31.24, 18, 0.4, 51]]) });
  const ask = (question) => record({ location: "Rome", date: "2025-07-14", question }, NOW);
  const right = await ask("Did the forecast of a 30 °C high and 19 °C low with no rain verify?");
  assert.equal(right.forecast_verified, true);
  assert.match(right.answer, /^Yes, the forecast verified at Rome, Italy on Mon 14 Jul 2025: the high was 31\.2°C \(88°F\) against 30°C \(86°F\) forecast, so the forecast was 1\.2°C too cold; .*You gave no rule, so I used temperatures within 2°C and wet or dry judged at 1 mm\./);
  const wrong = await ask("Forecast high 35 °C and 6 mm of rain. Did it verify, within 3 °C?");
  assert.equal(wrong.forecast_verified, false);
  assert.match(wrong.answer, /^No, .*3\.8°C too warm.*5\.6 mm too wet\. By item: high fail, rain fail\. The rule was temperatures within 3°C/);
  const open = await ask("How far off was a forecast high of 35 °C? Do not assume a tolerance.");
  assert.equal(open.forecast_verified, null);
  assert.match(open.answer, /^Forecast against record at Rome/);
  const limits = [["Verify that Rome went above 30 degrees.", true], ["Verify that Rome stayed below 30 °C.", false], ["Was the forecast right that it would drop below 10 °C?", false], ["Did the forecast of light rain come true, wet or dry at 0.2 mm?", true]];
  for (const [question, verified] of limits) assert.equal((await ask(question)).forecast_verified, verified, question);
  assert.match((await ask(limits[0][0])).answer, /^Yes, .*the high was 31\.2°C \(88°F\) against a forecast of above 30°C \(86°F\)\. Recorded/);
  assert.equal("forecast_verified" in await ask("How hot was it?"), false);
});

test("uses the station a question asks for, and says so when it has nothing", async () => {
  const station = (url) => (url.pathname.includes("search")
    ? json({ results: [{ filePath: "/data/daily-summaries/access/USC00000001.csv", boundingPoints: [{ coordinates: [-95.99, 36.15] }] }, { filePath: "/data/daily-summaries/access/USW00013968.csv", boundingPoints: [{ coordinates: [-95.89, 36.2] }] }] })
    : json([{ STATION: "USC00000001", TMAX: "33.0", TMIN: "20.0" }, { STATION: "USW00013968", NAME: "TULSA INTL AP, OK US", TMAX: "34.4", TMIN: "21.7", PRCP: "0.0" }]));
  mockFetch({ "archive-api.open-meteo.com": daily([[31, 18, 0.4, 51]]), "www.ncei.noaa.gov": station });
  const found = await record({ location: "Tulsa, Oklahoma", date: "2025-07-14", question: "What did the airport station record in Tulsa?" }, NOW);
  assert.deepEqual([found.temp_max_c, found.temp_min_c, found.precipitation_mm, found.station], [34.4, 21.7, 0, "USW00013968"]);
  assert.match(found.answer, /at the Tulsa Intl Ap station \(USW00013968\)/);
  mock.restoreAll();
  mockFetch({ "archive-api.open-meteo.com": daily([[31, 18, 0.4, 51]]), "www.ncei.noaa.gov": () => json([], 500) });
  assert.match((await record({ location: "Tulsa, Oklahoma", date: "2025-07-14", question: "NOAA station figures?" }, NOW)).answer, /NOAA had no station figures/);
});

test("wind forecasts are judged, by the question's own rule and figures when it gives them", () => {
  const windy = readClaim("The forecast was winds peaking at 20 km/h. Was it right? For reference, the observed maximum wind (10 m) was 27 km/h for that day. Rule: max wind holds within 5 km/h.");
  assert.deepEqual([windy.wind, windy.rule.wind, windy.given.wind], [20, 5, 27]);
  const miss = judge(windy, { wind: 24 });
  assert.equal(miss.verified, false);
  assert.match(miss.lines[0], /was 27 km\/h against 20 km\/h forecast, so the forecast was 7 km\/h too weak/);
  const two = readClaim("Forecast said gusts up to 41 km/h and 3 mm of rain. Did it hold? Observed gusts were 38 km/h and rain was 0 mm. Rule: gusts hold within 8 km/h, rain holds within 1 mm.");
  assert.deepEqual([two.gust, two.rain, two.given.gust, two.given.rain, two.rule.rain], [41, 3, 38, 0, 1]);
  const split = judge(two, { gust: 50, rain: 3 });
  assert.deepEqual([split.verified, split.partly, split.each], [false, true, "rain fail, strongest gust pass"]);
  assert.match(judge(readClaim("Forecast winds of 14 km/h, was it right?"), { wind: 10 }).rule, /You gave no rule, so I used wind within 10 km\/h/);
});
