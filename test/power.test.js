import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { unzip } from "../lib/zip.js";
import service from "../miners/power/index.js";
import { findPlace } from "../miners/power/places.js";
import { caisoDay, dayAheadPrice, parseHour } from "../miners/power/prices.js";
import { call, get, json, mockFetch, zip } from "./helpers.js";

afterEach(() => mock.restoreAll());
const NOW = Date.parse("2026-12-28T20:00:00Z");
const ask = (node_or_zone, interval_start) => dayAheadPrice({ node_or_zone, interval_start }, undefined, NOW);

test("unpacks one file and refuses broken or oversized zips", async () => {
  const bytes = zip({ "a.csv": "first", "b.csv": "second" });
  assert.equal((await unzip(bytes, (name) => name === "b.csv")).text, "second");
  assert.equal(await unzip(bytes, () => false), null);
  await assert.rejects(unzip(new Uint8Array(40), () => true));
  await assert.rejects(unzip(zip({ "a.csv": "x".repeat(5000) }), () => true, 1000));
});

test("knows its zones and nodes", () => {
  const cases = { NP15: "TH_NP15_GEN-APND", "TH_SP15_GEN-APND": "TH_SP15_GEN-APND", "CAISO SP15": "TH_SP15_GEN-APND", NYC: "N.Y.C.", "Zone J": "N.Y.C.", "NYISO Long Island": "LONGIL", CAPITL: "CAPITL", "DE-LU": "DE-LU", Germany: "DE-LU", France: "FR", "SLAP_PGCC-APND": "SLAP_PGCC-APND" };
  for (const [text, id] of Object.entries(cases)) assert.equal(findPlace(text)?.id, id, text);
  for (const text of ["ERCOT North Hub", "Lagos", "&node=x", "a b"]) assert.equal(findPlace(text), null, text);
});

test("reads times with or without a zone", () => {
  const cases = { "2026-12-28T18:00:00Z": 18, "2026-12-28T10:30:00-08:00": 18, "2026-12-28 18:00": 18, "2026-12-28T18": 18, "2026-12-28 18:45 UTC": 18 };
  for (const [text, hour] of Object.entries(cases)) assert.equal(new Date(parseHour(text, NOW).hour).getUTCHours(), hour, text);
  for (const text of ["yesterday", "2026-13-01T00:00", "2026-02-30T00:00", "2026-12-28"]) assert.throws(() => parseHour(text, NOW), { status: 400 }, text);
  assert.throws(() => parseHour("2027-03-01T00:00Z", NOW), { status: 422 });
});

const HEAD = "INTERVALSTARTTIME_GMT,INTERVALENDTIME_GMT,NODE_ID,LMP_TYPE,MW";
test("reads a California hour from the day's file", async () => {
  const csv = [HEAD, "2026-12-28T18:00:00-00:00,x,TH_NP15_GEN-APND,LMP,43.18875", "2026-12-28T18:00:00-00:00,x,TH_NP15_GEN-APND,MCC,1.5", "2026-12-28T19:00:00-00:00,x,TH_NP15_GEN-APND,LMP,45.2444"].join("\n");
  const calls = mockFetch({ "oasis.caiso.com": () => new Response(zip({ "x.csv": csv })) });
  const found = await ask("NP15", "2026-12-28T10:00:00-08:00");
  assert.deepEqual([found.lmp_usd_per_mwh, found.interval_start, found.currency], [43.18875, "2026-12-28T18:00:00.000Z", "USD"]);
  assert.equal(calls[0].searchParams.get("startdatetime"), "20261228T08:00-0000");
  assert.equal(calls[0].searchParams.get("enddatetime"), "20261229T08:00-0000");
  await assert.rejects(ask("NP15", "2026-12-28T20:00:00Z"), { status: 404 });
  mock.restoreAll();
  mockFetch({ "oasis.caiso.com": () => new Response(zip({ "x.xml": "<m:ERR_CODE>1000</m:ERR_CODE>" })) });
  await assert.rejects(ask("NOPE_X_1", "2026-12-28T18:00:00Z"), { status: 404 });
});

test("waits and asks California again when it limits calls", async () => {
  let asked = 0;
  mockFetch({ "oasis.caiso.com": () => ((asked += 1) === 1 ? new Response("", { status: 429 }) : new Response(zip({ "x.csv": `${HEAD}\n2026-12-28T18:00:00-00:00,x,N,LMP,7` }))) });
  assert.deepEqual(Object.values(await caisoDay("N", Date.parse("2026-12-28T18:00:00Z"), 1)), [7]);
  assert.equal(asked, 2);
});

const NY = (rows) => `Time Stamp,Name,PTID,LBMP ($/MWHr)\n${rows.map(([time, price]) => `${time},N.Y.C.,61761,${price},0,0`).join("\n")}\n`;
test("reads a New York hour in Eastern time, and older days from the month's file", async () => {
  mockFetch({ "mis.nyiso.com": ({ pathname }) => (pathname.endsWith("/20261228damlbmp_zone.csv") ? new Response(NY([["12/28/2026 12:00", 30.1], ["12/28/2026 13:00", 31.2]])) : pathname.endsWith("/20260701damlbmp_zone_csv.zip") ? new Response(zip({ "20260704damlbmp_zone.csv": NY([["07/04/2026 14:00", 55]]) })) : new Response("", { status: 404 })) });
  assert.equal((await ask("NYC", "2026-12-28T18:00:00Z")).lmp_usd_per_mwh, 31.2);
  assert.equal((await ask("NYC", "2026-07-04T18:00:00Z")).lmp_usd_per_mwh, 55);
  await assert.rejects(ask("NYC", "2026-12-29T18:00:00Z"), { status: 404 });
});

test("tells the two 1 AM hours apart when clocks go back", async () => {
  mockFetch({ "mis.nyiso.com": () => new Response(NY([["11/01/2026 01:00", 10], ["11/01/2026 01:00", 20]])) });
  assert.equal((await ask("NYC", "2026-11-01T05:00:00Z")).lmp_usd_per_mwh, 10);
  assert.equal((await ask("NYC", "2026-11-01T06:00:00Z")).lmp_usd_per_mwh, 20);
});

test("averages a European hour and converts it to dollars", async () => {
  const start = Date.parse("2026-12-28T18:00:00Z") / 1000;
  mockFetch({ "api.energy-charts.info": () => json({ unix_seconds: [0, 900, 1800, 2700, 3600].map((s) => start + s), price: [100, 110, 120, 130, 999] }), "api.frankfurter.dev": () => json({ rates: { USD: 1.1 } }) });
  const found = await ask("Germany", "2026-12-28T18:00:00Z");
  assert.deepEqual([found.lmp_usd_per_mwh, found.price_eur_per_mwh], [126.5, 115]);
  assert.match(found.answer, /converted from 115 euros at 1\.1/);
});

test("answers over HTTP and refuses other markets", async () => {
  const { body } = await call(service, get("/v1/price?node_or_zone=ERCOT%20North&interval_start=2026-12-28T18:00:00Z"));
  assert.equal(body.code, "not_covered");
});
