import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import service from "../miners/weather/index.js";
import { findPlace } from "../miners/weather/places.js";
import { distanceKm, nearest, temperature, waits } from "../miners/weather/reading.js";
import { call, get, json, mockFetch } from "./helpers.js";

waits.pauses = [1, 1, 1];
waits.extra = 50;
afterEach(() => mock.restoreAll());
const report = (extra) => ({ icaoId: "DNMM", obsTime: Math.floor(Date.now() / 1000) - 600, temp: 30, lat: 6.577, lon: 3.321, name: "Lagos/Muhammed Intl, LA, NG", ...extra });

const model = (temp, time = new Date().toISOString().slice(0, 16)) => json({ current: { time, interval: 900, temperature_2m: temp } });

test("finds towns from many ways of writing them", () => {
  const wanted = {
    "Lagos, Nigeria": ["Lagos", "Lagos, Nigeria", "What is the temperature in Lagos right now?"], "Paris, France": ["Paris"], "Paris, Texas, United States": ["Paris, TX", "Paris, Texas", "Paris Texas"],
    "London, Ontario, Canada": ["London, Ontario"], "New York City, New York, United States": ["NYC", "New York", "New York, NY"], "Cape Town, South Africa": ["current temperature in Cape Town, South Africa"],
    "Reykjavík, Iceland": ["Iceland", "Reykjavik, Iceland"], "Nice, France": ["what is the temperature in Nice right now"], "Washington, District of Columbia, United States": ["Washington, D.C.", "Washington DC"], Singapore: ["Singapore"],
  };
  for (const [label, texts] of Object.entries(wanted)) for (const text of texts) assert.equal(findPlace(text).label, label, text);
  assert.deepEqual([findPlace("40.7128° N, 74.0060° W").lon, findPlace("lat -33.87, lon 151.21").lat], [-74.006, -33.87]);
  assert.throws(() => findPlace("Zzyzxville"), { status: 422 });
  assert.throws(() => findPlace("95.5, 10.1"), { status: 400 });
  assert.throws(() => findPlace("?!"), { status: 400 });
});

test("takes the nearest fresh reading", async () => {
  assert.ok(Math.abs(distanceKm({ lat: 51.5, lon: 0 }, { lat: 48.85, lon: 2.35 }) - 339) < 5);
  const place = { lat: 6.45, lon: 3.39 };
  assert.equal(nearest(place, [report({ temp: 1, lat: 8 }), report()]).temp, 30);
  assert.equal(nearest(place, [report({ temp: null }), report({ obsTime: 1 }), report({ temp: 99 })]), null);
  mockFetch({ "aviationweather.gov": () => json([report()]) });
  const found = await temperature({ location: "Lagos" });
  assert.deepEqual([found.temperature_c, found.temperature_f, found.station], [30, 86, "DNMM"]);
  assert.match(found.answer, /^It is 30°C \(86°F\) in Lagos, Nigeria\. That was measured at \d\d:\d\d UTC on \d{4}-\d\d-\d\d at the Lagos\/Muhammed Intl weather station \(DNMM\), 16 km away\.$/);
});

test("reads the town itself, with the airport beside it", async () => {
  mockFetch({ "api.open-meteo.com": () => model(31.4), "aviationweather.gov": () => json([report()]) });
  const found = await temperature({ location: "Lagos" });
  assert.deepEqual([found.temperature_c, found.temperature_f, found.station_temperature_c], [31.4, 88.5, 30]);
  assert.match(found.answer, /^It is 31\.4°C \(88\.5°F\) in Lagos, Nigeria, by Open-Meteo's weather data for .*\. The nearest airport reading was 30°C at .*, 16 km away\.$/);
  mock.restoreAll();
  mockFetch({ "api.open-meteo.com": () => model(31.4) });
  assert.deepEqual([(await temperature({ location: "Lagos" })).temperature_c, (await temperature({ location: "Lagos" })).station], [31.4, undefined]);
  for (const bad of [model(null), model(99), model(20, "2020-01-01T00:00")]) {
    mock.restoreAll();
    mockFetch({ "api.open-meteo.com": () => bad.clone(), "aviationweather.gov": () => json([report()]) });
    assert.equal((await temperature({ location: "Lagos" })).temperature_c, 30);
  }
});

test("looks further out, then says so when nothing is near", async () => {
  let asked = 0;
  mock.method(globalThis, "fetch", async (url) => { if (String(url.url ?? url).includes("open-meteo")) return new Response(null, { status: 404 }); asked += 1; return asked === 1 ? new Response(null, { status: 204 }) : json([report({ lat: 7.5, lon: 4.5 })]); });
  assert.equal((await temperature({ location: "Lagos" })).distance_km, 169);
  mock.restoreAll();
  mockFetch({ "aviationweather.gov": () => json([]) });
  await assert.rejects(temperature({ location: "Lagos" }), { status: 422 });
  mock.restoreAll();
  mockFetch({});
  await assert.rejects(temperature({ location: "Lagos" }), { status: 503 });
});

test("answers over HTTP and falls back to the whole question", async () => {
  mockFetch({ "aviationweather.gov": () => json([report()]) });
  assert.equal((await call(service, get("/v1/temperature?location=here&question=How%20hot%20is%20Lagos%20today%3F"))).body.temperature_c, 30);
});
