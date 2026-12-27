import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { choose, lookUpCompany, normalName, parseJurisdiction, withoutForm } from "../miners/company/registry.js";
import service from "../miners/company/index.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const lei = (n) => `TEST00000000000000${String(n).padStart(2, "0")}`;
const record = (n, name, { status = "ACTIVE", place = "GB", other = [], registeredAs = `REG${n}`, lapsed = false, events = [] } = {}) => ({
  attributes: {
    lei: lei(n),
    entity: {
      legalName: { name }, otherNames: other.map((text) => ({ name: text })), jurisdiction: place, status, registeredAs, creationDate: "1947-11-27T00:00:00Z", eventGroups: [{ events }],
      legalAddress: { addressLines: ["1 High Street"], city: "Leeds", postalCode: "LS1 1AA", country: place.slice(0, 2) },
    },
    registration: { status: lapsed ? "LAPSED" : "ISSUED", lastUpdateDate: "2026-10-01T09:00:00Z" },
  },
});
const gleif = (...records) => mockFetch({ "api.gleif.org": () => json({ data: records }) });
const ask = (company, jurisdiction = "United Kingdom") => lookUpCompany({ company, jurisdiction });

test("treats legal forms and punctuation alike", () => {
  assert.equal(normalName("Example Public Limited Company"), normalName("EXAMPLE P.L.C."));
  assert.equal(normalName("Smith & Sons Limited"), normalName("smith and sons ltd."));
  assert.equal(withoutForm(normalName("Example Holdings GmbH")), "example holdings");
});

test("reads countries and US states", () => {
  assert.deepEqual([parseJurisdiction("UK").country, parseJurisdiction("Delaware").region, parseJurisdiction("US-DE").region, parseJurisdiction("Delaware, USA").region], ["GB", "US-DE", "US-DE", "US-DE"]);
  assert.deepEqual([parseJurisdiction("Georgia").country, parseJurisdiction("Georgia, United States").region], ["GE", "US-GA"]);
  for (const text of ["Narnia", "__proto__", "Delaware, France"]) assert.throws(() => parseJurisdiction(text), { status: 400 }, text);
});

test("answers yes for an active company and no for a dissolved one", async () => {
  gleif(record(1, "EXAMPLE PLC"), record(2, "EXAMPLE TREASURY PLC", { status: "INACTIVE", events: [{ type: "DISSOLUTION", status: "COMPLETED" }] }));
  const yes = await ask("Example plc");
  assert.deepEqual([yes.active, yes.legal_name, yes.registration_id, yes.jurisdiction, yes.incorporated], [true, "EXAMPLE PLC", "REG1", "GB", "1947-11-27"]);
  const no = await ask("Example Treasury PLC");
  assert.equal(no.active, false);
  assert.match(no.answer, /^No\. .*not active \(dissolution\)/);
});

test("never takes a near match or guesses between two", async () => {
  gleif(record(1, "EXAMPLE FOODS LTD"), record(2, "EXAMPLE FOODS PLC"));
  await assert.rejects(ask("Example"), { status: 404 });
  await assert.rejects(ask("Example Foods"), { status: 422 });
  await assert.rejects(ask("Example Foods LLP"), { status: 404 });
  assert.equal((await ask("Example Foods Limited")).lei, lei(1));
  assert.equal(choose([], "x"), null);
});

test("keeps to the place asked about", async () => {
  gleif(record(1, "EXAMPLE INC", { place: "US-DE" }), record(2, "EXAMPLE INC", { place: "US-NV" }));
  assert.equal((await ask("Example Inc", "Delaware")).lei, lei(1));
  await assert.rejects(ask("Example Inc", "Texas"), { status: 404 });
  await assert.rejects(ask("Example Inc", "US"), { status: 422 });
});

test("looks up registration numbers and LEIs", async () => {
  const calls = mockFetch({ "api.gleif.org": (url) => json({ data: url.pathname.endsWith(lei(3)) ? record(3, "EXAMPLE PLC") : url.search.includes("registeredAs") ? [record(3, "EXAMPLE PLC", { registeredAs: "00445790" })] : [] }) });
  assert.equal((await ask("00445790")).lei, lei(3));
  assert.equal((await ask(lei(3).toLowerCase())).lei, lei(3));
  await assert.rejects(ask(lei(3), "France"), { status: 404 });
  assert.ok(calls.every((url) => url.hostname === "api.gleif.org"));
});

test("says that no record is not proof, and fails safely", async () => {
  gleif();
  const missing = await call(service, get("/v1/company?company=Nobody%20Ltd&jurisdiction=UK"));
  assert.equal(missing.status, 404);
  assert.match(missing.body.error, /doesn't show that the company is unregistered/);
  mock.restoreAll();
  mockFetch({ "api.gleif.org": () => json({ data: [{ attributes: {} }] }) });
  await assert.rejects(ask("Example plc"), { status: 503 });
});

test("sends the name as data, never as part of the address", async () => {
  const calls = gleif();
  await assert.rejects(ask("x&filter[entity.status]=ACTIVE/../../"), { status: 404 });
  assert.equal(calls[0].pathname, "/api/v1/lei-records");
  assert.equal(calls[0].searchParams.get("filter[entity.status]"), null);
});
