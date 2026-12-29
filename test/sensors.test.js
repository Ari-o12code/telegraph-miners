import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import service from "../miners/sensors/index.js";
import { parseMetric, parseSensor, readSensor } from "../miners/sensors/readings.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const NOW = Date.parse("2026-12-28T20:00:00Z");
const ask = (sensor, metric) => readSensor({ sensor, metric }, NOW);

test("tells networks and quantities apart", () => {
  const sensors = { "USGS 01646500": "usgs", "NOAA station 8454000": "tides", 46042: "buoy", "NDBC buoy 46042": "buoy", ktnc1: "buoy" };
  for (const [text, network] of Object.entries(sensors)) assert.equal(parseSensor(text).network, network, text);
  for (const text of ["", "Potomac", "../x", "123"]) assert.throws(() => parseSensor(text), { status: 400 }, text);
  const metrics = { discharge: "discharge", "gage_height": "gage height", "Water Temperature": "water temperature", wind: "wind speed", "wind gust": "wind gust", "significant wave height": "wave height", temperature: "water temperature", pH: "pH" };
  for (const [text, name] of Object.entries(metrics)) assert.equal(parseMetric(text).name, name, text);
  assert.throws(() => parseMetric("humidity"), { status: 422 });
});

const river = (value, dateTime, more = {}) => ({ value: { timeSeries: [{ sourceInfo: { siteName: "TEST RIVER" }, variable: { unit: { unitCode: "ft3/s" }, noDataValue: -999999 }, values: [{ value: [{ value, dateTime, qualifiers: ["P"] }] }], ...more }] } });
test("reads a river gauge", async () => {
  const calls = mockFetch({ "waterservices.usgs.gov": () => json(river("4720", "2026-12-28T14:30:00.000-05:00")) });
  const found = await ask("01646500", "discharge");
  assert.deepEqual([found.value, found.unit, found.observed_at, found.provisional], [4720, "ft3/s", "2026-12-28T19:30:00.000Z", true]);
  assert.equal(calls.at(-1).searchParams.get("parameterCd"), "00060");
  mock.restoreAll();
  mockFetch({ "waterservices.usgs.gov": () => json(river("-999999", "2026-12-28T14:30:00.000-05:00")) });
  await assert.rejects(ask("01646500", "discharge"), { status: 404 });
  mock.restoreAll();
  mockFetch({ "waterservices.usgs.gov": () => json(river("10", "2026-12-01T00:00:00Z")) });
  await assert.rejects(ask("01646500", "discharge"), { status: 404, message: /last reported/ });
});

test("reads the newer river service first", async () => {
  const item = (value, time) => ({ properties: { value, time, unit_of_measure: "ft^3/s", approval_status: "Provisional" } });
  const calls = mockFetch({ "api.waterdata.usgs.gov": () => json({ features: [item("41000", "2026-12-28T18:00:00+00:00"), item("41900", "2026-12-28T19:50:00+00:00")] }) });
  const found = await ask("01646500", "streamflow");
  assert.deepEqual([found.value, found.unit, found.observed_at], [41900, "ft3/s", "2026-12-28T19:50:00.000Z"]);
  assert.equal(calls.length, 1);
  mock.restoreAll();
  mockFetch({ "api.waterdata.usgs.gov": () => json({ features: [] }) });
  await assert.rejects(ask("99999999", "discharge"), { status: 404 });
});

test("reads a tide station", async () => {
  mockFetch({ "api.tidesandcurrents.noaa.gov": ({ searchParams }) => json(searchParams.get("product") === "wind" ? { metadata: { name: "Providence" }, data: [{ t: "2026-12-28 19:48", s: "3.1", d: "200", g: "5.5" }] } : { error: { message: "No data was found" } }) });
  const wind = await ask("8454000", "wind gust");
  assert.deepEqual([wind.value, wind.unit, wind.site], [5.5, "m/s", "Providence"]);
  await assert.rejects(ask("8454000", "water level"), { status: 404 });
});

const FILE = "#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP  DEWP  VIS PTDY  TIDE\n#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC  degC  nmi  hPa    ft\n2026 12 28 19 50 310 11.0 14.0    MM    MM    MM  MM 1019.4  12.6  14.1   9.0   MM   MM    MM\n2026 12 28 19 40 310 10.0 13.0   3.2    12   7.9 306 1019.3  12.6  14.1   9.1   MM   MM    MM\n2026 12 28 19 3";
test("reads a buoy, taking the latest row that has the value", async () => {
  mockFetch({ "www.ndbc.noaa.gov": () => new Response(FILE) });
  assert.deepEqual([(await ask("46042", "wind speed")).value, (await ask("46042", "wind speed")).observed_at], [11, "2026-12-28T19:50:00.000Z"]);
  const waves = await ask("46042", "wave height");
  assert.deepEqual([waves.value, waves.unit, waves.observed_at], [3.2, "m", "2026-12-28T19:40:00.000Z"]);
  await assert.rejects(ask("46042", "discharge"), { status: 422 });
});

test("answers over HTTP", async () => {
  mockFetch({ "www.ndbc.noaa.gov": () => new Response("<html>", { status: 404 }) });
  assert.equal((await call(service, get("/v1/reading?sensor=99999&metric=wind"))).body.code, "not_found");
});
