import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { checkTravel, closesAirport, minutesOf, parseStations, parseStatus } from "../miners/airports/status.js";
import { findFlight } from "../miners/airports/flights.js";
import { findLines } from "../miners/airports/london.js";
import service from "../miners/airports/index.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const NOW = Date.parse("2026-12-22T20:10:00Z");
const type = (name, body) => `<Delay_type><Name>${name}</Name>${body}</Delay_type>`;
const feed = (...parts) => `<?xml version="1.0"?><AIRPORT_STATUS_INFORMATION><Update_Time>Tue Dec 22 20:05:00 2026 GMT</Update_Time>${parts.join("")}</AIRPORT_STATUS_INFORMATION>`;
const BUSY = feed(
  type("Ground Stop Programs", "<Ground_Stop_List><Program><ARPT>LGA</ARPT><Reason>thunderstorms</Reason><End_Time>5:00 pm EST</End_Time></Program></Ground_Stop_List>"),
  type("Ground Delay Programs", "<Ground_Delay_List><Ground_Delay><ARPT>SFO</ARPT><Reason>low ceilings &amp; fog</Reason><Avg>1 hour and 12 minutes</Avg><Max>3 hours</Max></Ground_Delay></Ground_Delay_List>"),
  type("General Arrival/Departure Delay Info", '<Arrival_Departure_Delay_List><Delay><ARPT>BOS</ARPT><Reason>wind</Reason><Arrival_Departure Type="Departure"><Min>16 minutes</Min><Max>30 minutes</Max><Trend>Increasing</Trend></Arrival_Departure></Delay></Arrival_Departure_Delay_List>'),
  type("Airport Closures", "<Airport_Closure_List><Airport><ARPT>LAS</ARPT><Reason>!LAS 12/001 LAS AD AP CLSD TO NON SKED TRANSIENT GA ACFT EXC PPR 2612010000-2701010000</Reason></Airport><Airport><ARPT>ASE</ARPT><Reason>!ASE 12/010 ASE AD AP CLSD 2612221800-2612230200</Reason></Airport></Airport_Closure_List>"),
);
const fresh = (key, run) => run();
const ask = (text, xml = BUSY) => {
  mock.restoreAll();
  mockFetch({ "nasstatus.faa.gov": () => new Response(xml) });
  return checkTravel(text, fresh, NOW);
};

test("reads airports from codes, names and routes", () => {
  const cases = { ATL: "ATL", atl: "ATL", KATL: "ATL", "JFK-LAX": "JFK,LAX", "jfk to lax": "JFK,LAX", "Boston Logan": "BOS", "Chicago O'Hare": "ORD", "UA123 SFO to BOS": "SFO,BOS", "flights from Denver to Seattle": "DEN,SEA" };
  for (const [text, codes] of Object.entries(cases)) assert.equal(parseStations(text).found.join(), codes, text);
  for (const text of ["New York", "New York to Chicago O'Hare"]) assert.throws(() => parseStations(text), { status: 422 }, text);
  for (const text of ["", "hello there", "the train", "gate 12"]) assert.throws(() => parseStations(text), { status: 400 }, text);
});

test("says yes with the reason and the delay", async () => {
  const sfo = await ask("SFO-DEN");
  assert.deepEqual([sfo.disrupted, sfo.status, sfo.delay_minutes, sfo.reason, sfo.route_or_flight], [true, "delayed", 72, "low ceilings & fog", "SFO-DEN"]);
  assert.match(sfo.answer, /^Yes\. San Francisco \(SFO\) has a ground delay program averaging 1 h 12 min/);
  assert.deepEqual([(await ask("LGA")).status, (await ask("BOS")).delay_minutes, (await ask("ASE")).status], ["ground stop", 30, "closed"]);
});

test("says no when the FAA lists nothing, and when a closure only bars some aircraft", async () => {
  for (const text of ["ATL", "LAS"]) {
    const { disrupted, delay_minutes, answer } = await ask(text);
    assert.deepEqual([disrupted, delay_minutes], [false, 0], text);
    assert.match(answer, /^No\. .*Single flights can still differ/);
  }
  assert.equal((await ask("ATL", feed())).disrupted, false);
});

test("won't say no for an airport it can't see", async () => {
  await assert.rejects(ask("ATL-LHR"), { status: 422 });
  const partly = await ask("SFO-LHR");
  assert.equal(partly.disrupted, true);
  assert.match(partly.answer, /can't see LHR/);
});

const route = (...codes) => ({ response: { flightroute: { origin: { iata_code: codes[0] }, destination: { iata_code: codes[1] } } } });
const fly = (text, routes) => {
  mock.restoreAll();
  mockFetch({ "nasstatus.faa.gov": () => new Response(BUSY), "api.adsbdb.com": () => (routes ? json(routes) : new Response("", { status: 404 })), "vrs-standing-data.adsb.lol": () => new Response("", { status: 404 }) });
  return checkTravel(text, fresh, NOW);
};

test("finds the flight number in words or codes", () => {
  const cases = { DL404: "DL404", "Is DL 404 delayed today?": "DL404", "Delta 404": "DL404", "United Airlines flight 0123": "UA123", "B6 915 to BOS": "B6915", UAL123: "UAL123", "ATL on Dec 24": null, "JFK-LAX": null, "terminal 4 at JFK": null };
  for (const [text, flight] of Object.entries(cases)) assert.equal(findFlight(text).flight, flight, text);
});

test("checks both airports of a flight, and says what it can't see", async () => {
  const late = await fly("is DL404 delayed", route("SFO", "JFK"));
  assert.deepEqual([late.disrupted, late.route_or_flight, late.route.join()], [true, "DL404", "SFO,JFK"]);
  assert.match(late.answer, /DL404 usually flies SFO to JFK.*can't see this flight's own delay/);
  const clear = await fly("DL1 and is there a ground stop at ATL?", route("DEN", "SEA"));
  assert.equal(clear.disrupted, false);
  assert.match(clear.answer, /^No airport disruption\. .*DEN.*SEA|ATL/);
  await fly("AA1 to LAX", route("JFK", "LAX"));
  assert.ok(globalThis.fetch.mock.calls.some(({ arguments: [url] }) => String(url).endsWith("/AAL1")));
  await assert.rejects(fly("UA123", route("LHR", "IAD")), { status: 422 });
  await assert.rejects(fly("ZZ9999", null), { status: 422 });
  assert.equal((await fly("ZZ9999 from SFO", null)).disrupted, true);
});

test("asks a second route list when the first is down, and never invents a route", async () => {
  const status = { "nasstatus.faa.gov": () => new Response(BUSY), "api.adsbdb.com": () => new Response("", { status: 500 }) };
  mockFetch({ ...status, "vrs-standing-data.adsb.lol": (url) => (assert.equal(url.pathname, "/routes/DA/DAL404.json"), json({ callsign: "DAL404", _airport_codes_iata: "SFO-JFK" })) });
  assert.deepEqual((await checkTravel("DL404", fresh, NOW)).route, ["SFO", "JFK"]);
  mock.restoreAll();
  mockFetch({ ...status, "vrs-standing-data.adsb.lol": () => json({ callsign: "DAL1", _airport_codes_iata: "SFO-JFK" }) });
  await assert.rejects(checkTravel("DL404", fresh, NOW), { status: 503 });
  mock.restoreAll();
  mockFetch({ ...status, "vrs-standing-data.adsb.lol": () => new Response("", { status: 404 }) });
  await assert.rejects(checkTravel("DL404", fresh, NOW), { status: 503 });
});

const tube = (id, severity, words = "Good Service", modeName = "tube") => ({ id, name: id[0].toUpperCase() + id.slice(1), modeName, lineStatuses: [{ statusSeverity: severity, statusSeverityDescription: words, ...(severity === 10 ? {} : { reason: "Signal failure at Bank." }) }] });
test("reads London lines", async () => {
  mock.restoreAll();
  const lines = [tube("victoria", 10), tube("northern", 9, "Minor Delays"), ...["central", "circle", "district", "jubilee", "bakerloo", "piccadilly", "metropolitan", "waterloo-city"].map((id) => tube(id, 10)), tube("dlr", 20, "Service Closed", "dlr")];
  mockFetch({ "api.tfl.gov.uk": () => json(lines) });
  const ask = (text) => checkTravel(text, fresh, NOW);
  assert.equal((await ask("Victoria line")).disrupted, false);
  const northern = await ask("Is the Northern line disrupted?");
  assert.deepEqual([northern.disrupted, northern.status], [true, "minor delays"]);
  assert.match(northern.answer, /^Yes\. The Northern line has minor delays.*Signal failure/);
  assert.equal((await ask("London Underground")).disrupted, true);
  assert.equal((await ask("DLR")).disrupted, false);
  assert.deepEqual([findLines("central Denver"), findLines("Victoria to Vancouver")], [[], []]);
});

test("refuses a feed that is stale, cut short or not the feed", () => {
  assert.throws(() => parseStatus(feed(), NOW + 3_600_000), { status: 503 });
  assert.throws(() => parseStatus(BUSY.slice(0, -30), NOW), { status: 503 });
  assert.throws(() => parseStatus("<html>Down for maintenance</html>", NOW), { status: 503 });
});

test("reads closure notices and times", () => {
  assert.equal(closesAirport("!X 12/01 X AD AP CLSD 2612230000-2612240000", NOW), false);
  assert.equal(closesAirport("!X 12/01 X AD AP CLSD 2612220000-2612240000EST", NOW), true);
  assert.deepEqual(["2 hours and 5 minutes", "45 minutes", "1 hour", "soon", undefined].map(minutesOf), [125, 45, 60, null, null]);
});

test("answers over HTTP and passes on an outage", async () => {
  mockFetch({ "nasstatus.faa.gov": () => new Response("", { status: 500 }) });
  const { status, body } = await call(service, get("/v1/disruption?route_or_flight=ATL"));
  assert.deepEqual([status, body.code], [503, "source_unavailable"]);
});
