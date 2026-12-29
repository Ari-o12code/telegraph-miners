import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { unzip } from "../lib/zip.js";
import service from "../miners/power/index.js";
import { findPlace, placeIn } from "../miners/power/places.js";
import { caisoDay, dayAheadPrice } from "../miners/power/prices.js";
import { readHour } from "../miners/power/when.js";
import { call, get, json, mockFetch, zip } from "./helpers.js";

afterEach(() => mock.restoreAll());
const NOW = Date.parse("2026-12-28T20:00:00Z");
const ask = (node_or_zone, interval_start, question) => dayAheadPrice({ node_or_zone, interval_start, question }, undefined, NOW);

test("unpacks one file and refuses broken or oversized zips", async () => {
  const bytes = zip({ "a.csv": "first", "b.csv": "second" });
  assert.equal((await unzip(bytes, (name) => name === "b.csv")).text, "second");
  assert.equal(await unzip(bytes, () => false), null);
  await assert.rejects(unzip(new Uint8Array(40), () => true));
  await assert.rejects(unzip(zip({ "a.csv": "x".repeat(5000) }), () => true, 1000));
});

test("knows its zones and nodes", () => {
  const cases = { NP15: "TH_NP15_GEN-APND", "TH_SP15_GEN-APND": "TH_SP15_GEN-APND", "CAISO SP15": "TH_SP15_GEN-APND", NYC: "N.Y.C.", "Zone J": "N.Y.C.", "NYISO Long Island": "LONGIL", CAPITL: "CAPITL", "DE-LU": "DE-LU", Germany: "DE-LU", France: "FR", "SLAP_PGCC-APND": "SLAP_PGCC-APND", "ERCOT Houston Hub": "HB_HOUSTON", LZ_WEST: "LZ_WEST", "MISO Indiana Hub": "INDIANA.HUB", "ISO-NE Internal Hub": ".H.INTERNAL_HUB", ".Z.MAINE": ".Z.MAINE", "SPP South Hub": "SPPSOUTH_HUB", Stockholm: "SE3" };
  for (const [text, id] of Object.entries(cases)) assert.equal(findPlace(text)?.id, id, text);
  for (const text of ["PJM Western Hub", "Lagos", "&node=x", "a b"]) assert.equal(findPlace(text), null, text);
});

test("finds a node, hub or market inside a sentence", () => {
  const cases = { "day-ahead LMP at TH_SP15_GEN-APND for 18:00Z?": "TH_SP15_GEN-APND", "What did power cost at the NP15 trading hub?": "TH_NP15_GEN-APND", "California power price yesterday": "TH_NP15_GEN-APND", CAISO: "TH_NP15_GEN-APND", "ERCOT north hub price": "HB_NORTH", "NYISO Zone J price": "N.Y.C.", "power price in France": "FR", "the SCE load point": "DLAP_SCE-APND" };
  for (const [text, id] of Object.entries(cases)) assert.equal((findPlace(text) ?? placeIn(text))?.id, id, text);
  for (const text of ["PJM western hub", "Lagos", ""]) assert.equal(placeIn(text), null, text);
});

test("reads the hour from the field, then from the question", () => {
  const hour = (field, question, market = "CAISO") => new Date(readHour(field, question, market, NOW).hour).toISOString().slice(0, 13);
  const cases = [
    ["2026-12-28T18:00:00Z", "", "2026-12-28T18"], ["2026-12-28T10:30:00-08:00", "", "2026-12-28T18"], ["2026-12-28 18:00", "", "2026-12-28T18"], ["2026-12-28T18", "", "2026-12-28T18"], ["2026-12-28 18:45 UTC", "", "2026-12-28T18"], ["20261228T18:00Z", "", "2026-12-28T18"],
    ["2026-12-28 10:00 PST", "", "2026-12-28T18"], ["2026-12-28 10:00", "NP15 at 10:00 Pacific on 28 December", "2026-12-28T18"], ["2026-12-28T18:00", "NP15 at 10 AM Pacific on 28 December", "2026-12-28T18"],
    ["2026-12-27 HE14", "", "2026-12-27T21"], ["2026-12-27T14:00", "price for hour ending 14 on December 27", "2026-12-27T21"], ["2026-12-28T10:00", "NP15, December 28 2026, hour ending 10: day-ahead LMP", "2026-12-28T17"], ["2026-12-27T21:00:00Z", "price for hour ending 14 Pacific on December 27", "2026-12-27T21"], ["hour ending 2026-12-28T19:00:00Z", "", "2026-12-28T18"],
    ["2026-12-28", "", "2026-12-28T08"], ["2026-12-27", "at 6 PM on December 27", "2026-12-28T02"], ["December 27, 2026 at 6 PM", "", "2026-12-28T02"], ["yesterday 5pm", "", "2026-12-28T01"], [undefined, "the CAISO price now", "2026-12-28T20"],
  ];
  for (const [field, question, wanted] of cases) assert.equal(hour(field, question), wanted, `${field} ${question}`);
  assert.equal(hour("2026-07-04 14:00 ET", "", "NYISO"), "2026-07-04T18");
  assert.equal(hour("28 Dec 2026, 18:00 CET", "", "EPEX"), "2026-12-28T17");
  for (const text of ["whenever", "2026-13-01T00:00", "2026-02-30T00:00"]) assert.throws(() => readHour(text, "", "CAISO", NOW), { status: 400 }, text);
  assert.throws(() => readHour("2027-03-01T00:00Z", "", "CAISO", NOW), { status: 422 });
});

const HEAD = "INTERVALSTARTTIME_GMT,INTERVALENDTIME_GMT,NODE_ID,LMP_TYPE,MW";
test("reads a California hour from the day's file", async () => {
  const csv = [HEAD, "2026-12-28T18:00:00-00:00,x,TH_NP15_GEN-APND,LMP,43.18875", "2026-12-28T18:00:00-00:00,x,TH_NP15_GEN-APND,MCC,1.5", "2026-12-28T19:00:00-00:00,x,TH_NP15_GEN-APND,LMP,45.2444"].join("\n");
  const calls = mockFetch({ "oasis.caiso.com": () => new Response(zip({ "x.csv": csv })) });
  const found = await ask("NP15", "2026-12-28T10:00:00-08:00");
  assert.deepEqual([found.lmp_usd_per_mwh, found.interval_start, found.currency], [43.18875, "2026-12-28T18:00:00.000Z", "USD"]);
  assert.equal(calls[0].searchParams.get("startdatetime"), "20261228T08:00-0000");
  assert.equal(calls[0].searchParams.get("enddatetime"), "20261229T08:00-0000");
  assert.match((await ask("NP15", "2026-12-28T18:00:00Z", "Was the real-time price above $50 at 18:00Z on Dec 28?")).answer, /^No\. The CAISO day-ahead price .*not the real-time one\.$/);
  await assert.rejects(ask("NP15", "2026-12-28T20:00:00Z"), { status: 404 });
  mock.restoreAll();
  mockFetch({ "oasis.caiso.com": () => new Response(zip({ "x.xml": "<m:ERR_CODE>1000</m:ERR_CODE>" })) });
  await assert.rejects(ask("NOPE_X_1", "2026-12-28T18:00:00Z"), { status: 404 });
});

test("waits and asks California again when it limits calls", async () => {
  let asked = 0;
  mockFetch({ "oasis.caiso.com": () => ((asked += 1) === 1 ? new Response("", { status: 429 }) : new Response(zip({ "x.csv": `${HEAD}\n2026-12-28T18:00:00-00:00,x,N,LMP,7` }))) });
  assert.deepEqual(Object.values(await caisoDay("N", Date.parse("2026-12-28T18:00:00Z"), [1])), [7]);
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

const FX = { "api.frankfurter.dev": () => json({ rates: { USD: 1.1 } }) };
const HOUR = Date.parse("2026-12-28T18:00:00Z");
test("reads a European hour from the German regulator and converts it to dollars", async () => {
  const calls = mockFetch({ ...FX, "www.smard.de": ({ pathname }) => json(pathname.endsWith("index_hour.json") ? { timestamps: [HOUR - 9e8, HOUR - 6e7, HOUR + 6e8] } : { series: [[HOUR - 3_600_000, 1], [HOUR, 115], [HOUR + 3_600_000, null]] }) });
  const found = await ask("Germany", "2026-12-28T18:00:00Z");
  assert.deepEqual([found.lmp_usd_per_mwh, found.price_eur_per_mwh], [126.5, 115]);
  assert.match(found.answer, /is \$126\.5 per MWh, converted from 115 euros at 1\.1/);
  assert.ok(calls.some(({ pathname }) => pathname.endsWith(`/4169_DE_hour_${HOUR - 6e7}.json`)));
  await assert.rejects(ask("France", "2026-12-28T19:00:00Z"), { status: 404 });
});

test("falls back to another source for a European hour, averaging its quarters", async () => {
  const down = { "www.smard.de": () => new Response("", { status: 500 }) };
  const at = (minutes) => new Date(HOUR + minutes * 60_000).toISOString().slice(0, 19);
  mockFetch({ ...FX, ...down, "api.energidataservice.dk": () => json({ records: [0, 15, 30, 45].map((minutes, i) => ({ TimeUTC: at(minutes), PriceArea: "SE4", DayAheadPriceEUR: 10 + i * 10 })) }) });
  assert.equal((await ask("SE4", "2026-12-28T18:00:00Z")).price_eur_per_mwh, 25);
  mock.restoreAll();
  mockFetch({ ...FX, "www.elprisetjustnu.se": ({ pathname }) => (pathname === "/api/v1/prices/2026/12-28_SE1.json" ? json([{ EUR_per_kWh: 0.02, time_start: "2026-12-28T19:00:00+01:00" }, { EUR_per_kWh: 0.04, time_start: "2026-12-28T19:15:00+01:00" }, { EUR_per_kWh: 9, time_start: "2026-12-28T20:00:00+01:00" }]) : new Response("", { status: 404 })) });
  assert.equal((await ask("SE1", "2026-12-28T18:00:00Z")).price_eur_per_mwh, 30);
  await assert.rejects(ask("SE1", "2026-12-29T18:00:00Z"), { status: 404 });
});

test("reads Texas, Midwest, New England and Southwest prices for the right local hour", async () => {
  const page = (cells) => `<tr>${cells.map((cell) => `<td class="x">${cell}</td>`).join("")}</tr>`;
  mockFetch({
    "www.ercot.com": () => new Response(`<table><tr><th>Oper Day</th><th>Hour Ending</th><th>HB_HOUSTON</th><th>HB_NORTH</th></tr>${page(["12/28/2026", "12", "8", "5"])}${page(["12/28/2026", "13", "7.31", "5.01"])}</table>`),
    "docs.misoenergy.org": () => new Response(`Day Ahead Market ExPost LMPs\r\n12/28/2026\r\n\r\n,,,All Hours-Ending are Eastern Standard Time (EST)\r\nNode,Type,Value,HE 1\r\nINDIANA.HUB,Hub,LMP,${Array.from({ length: 24 }, (_, i) => i + 1).join(",")}\r\nINDIANA.HUB,Hub,MCC,0\r\n`),
    "www.iso-ne.com": () => new Response(`"D","12/28/2026","13","4000",".H.INTERNAL_HUB","HUB",41.5,1,2,3\n"D","12/28/2026","14","4000",".H.INTERNAL_HUB","HUB",42.5,1,2,3\n`),
    "portal.spp.org": ({ searchParams }) => (searchParams.get("path") === "/2026/12/By_Day/DA-LMP-SL-202612280100.csv" ? new Response("Interval,GMTIntervalEnd,BAA,Settlement Location,Pnode,LMP,MLC,MCC,MEC\n12/28/2026 13:00:00,12/28/2026 19:00:00,SPP,SPPSOUTH_HUB,SPPSOUTH_HUB,-1.25,0,0,0\n") : new Response("", { status: 404 })),
  });
  const price = async (node) => (await ask(node, "2026-12-28T18:00:00Z")).lmp_usd_per_mwh;
  assert.deepEqual([await price("HB_NORTH"), await price("Indiana Hub"), await price("Mass Hub"), await price("SPP South Hub")], [5.01, 14, 42.5, -1.25]);
  await assert.rejects(ask("MISO NOPE.X", "2026-12-28T18:00:00Z"), { status: 404 });
});

test("answers over HTTP and refuses other markets", async () => {
  for (const node of ["PJM Western Hub", "Lagos"]) {
    const { body } = await call(service, get(`/v1/price?node_or_zone=${encodeURIComponent(node)}&interval_start=2026-12-28T18:00:00Z`));
    assert.equal(body.code, "not_covered");
  }
});
