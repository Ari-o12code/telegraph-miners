import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { airQuality, strip } from "../miners/air/air.js";
import { european, indexFor, levelOf } from "../miners/air/index-table.js";
import { json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const NOW = Date.parse("2026-12-30T10:20:00Z");
const HOST = "air-quality-api.open-meteo.com";
function hours(url) {
  const ask = url.searchParams;
  const [from, to] = ask.get("start_date") ? [Date.parse(ask.get("start_date")), Date.parse(ask.get("end_date")) + 86_400_000] : [Date.parse("2026-12-28"), Date.parse("2027-01-06")];
  const time = [];
  for (let at = from; at < to; at += 3_600_000) time.push(new Date(at).toISOString().slice(0, 16));
  const north = Number(ask.get("latitude")) > 20;
  const all = (value) => time.map((_, i) => value + (i % 24));
  return json({ utc_offset_seconds: 3600, hourly: { time, us_aqi: all(north ? 140 : 60), european_aqi: all(40), pm2_5: all(north ? 48 : 18), pm10: all(40), ozone: all(30), nitrogen_dioxide: all(12), sulphur_dioxide: all(3), carbon_monoxide: all(200), dust: all(1) } });
}

test("air: turns concentrations into the EPA's index", () => {
  assert.deepEqual([indexFor("pm2_5", 9), indexFor("pm2_5", 35.5), indexFor("pm2_5", 40), indexFor("pm10", 155), indexFor("ozone", 71), indexFor("pm2_5", 900)], [50, 101, 112, 101, 101, 500]);
  assert.deepEqual([levelOf(50).category, levelOf(151).category, levelOf(301).category], ["Good", "Unhealthy", "Hazardous"]);
  assert.deepEqual([european(20), european(41), european(130)], ["Good", "Moderate", "Extremely poor"]);
});

test("air: reads a place now, on a past day and ahead", async () => {
  mockFetch({ [HOST]: hours });
  const now = await airQuality({ location: "Lagos, Nigeria" }, NOW);
  assert.deepEqual([now.aqi, now.category, now.dominant_pollutant, now.pm2_5], [71, "Moderate", "PM2.5", 29]);
  assert.match((await airQuality({ location: "Delhi", question: "Is it safe to run outside in Delhi right now?" }, NOW)).answer, /^No\. .*Delhi, India is 151/);
  assert.match((await airQuality({ location: "Paris", question: "What will air quality be in Paris tomorrow?" }, NOW)).answer, /forecast to peak at 163.*31 Dec 2026/);
  assert.match((await airQuality({ location: "Kathmandu", question: "Air quality in Kathmandu on 2026-11-05" }, NOW)).answer, /peaked at 163.*5 Nov 2026/);
});

test("air: takes a point for a place and last Monday for the past", async () => {
  mockFetch({ [HOST]: hours });
  assert.equal((await airQuality({ location: "28.61, 77.21", question: "AQI at 28.61, 77.21" }, NOW)).aqi, 151);
  assert.match((await airQuality({ location: "Madrid", question: "How was Madrid's air quality last Monday?" }, NOW)).answer, /peaked at 163.*28 Dec 2026/);
});

test("air: compares two places and explains figures given", async () => {
  mockFetch({ [HOST]: hours });
  const pair = await airQuality({ location: "Lagos", question: "Compare the air quality in Lagos and Delhi" }, NOW);
  assert.match(pair.answer, /^Delhi, India has the worse air, for now .*Delhi, India a US AQI of 151, Unhealthy; Lagos, Nigeria a US AQI of 71/);
  assert.match((await airQuality({ location: "What does an AQI of 165 mean?" }, NOW)).answer, /^An AQI of 165 is Unhealthy/);
  assert.equal((await airQuality({ location: "PM2.5 40 µg/m3", question: "What AQI does a PM2.5 of 40 µg/m3 give?" }, NOW)).aqi, 112);
  assert.match((await airQuality({ location: "What is the difference between PM2.5 and PM10?" }, NOW)).answer, /2\.5 micrometres/);
  assert.equal(strip("Current US AQI and dominant pollutant for São Paulo, Brazil").includes("AQI"), false);
});
