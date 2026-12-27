import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { checkTravel, closesAirport, minutesOf, parseStations, parseStatus } from "../miners/airports/status.js";
import service from "../miners/airports/index.js";
import { call, get, mockFetch } from "./helpers.js";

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
const fresh = (run) => run();
const ask = (text, xml = BUSY) => {
  mock.restoreAll();
  mockFetch({ "nasstatus.faa.gov": () => new Response(xml) });
  return checkTravel(text, fresh, NOW);
};

test("reads airports from codes, names and routes", () => {
  const cases = { ATL: "ATL", atl: "ATL", KATL: "ATL", "JFK-LAX": "JFK,LAX", "jfk to lax": "JFK,LAX", "Boston Logan": "BOS", "Chicago O'Hare": "ORD", "UA123 SFO to BOS": "SFO,BOS", "flights from Denver to Seattle": "DEN,SEA" };
  for (const [text, codes] of Object.entries(cases)) assert.equal(parseStations(text).found.join(), codes, text);
  for (const text of ["UA123", "New York", "New York to Chicago O'Hare"]) assert.throws(() => parseStations(text), { status: 422 }, text);
  for (const text of ["", "hello there", "the train"]) assert.throws(() => parseStations(text), { status: 400 }, text);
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
