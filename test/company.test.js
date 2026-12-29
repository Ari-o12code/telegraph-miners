import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { normalName, otherForm, withoutForm } from "../miners/company/names.js";
import { pick } from "../miners/company/national.js";
import { choose, lookUpCompany, parseJurisdiction } from "../miners/company/registry.js";
import service from "../miners/company/index.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const lei = (n) => `TEST00000000000000${String(n).padStart(2, "0")}`;
const record = (n, name, { created = "1947-11-27T00:00:00Z", status = "ACTIVE", place = "GB", other = [], registeredAs = `REG${n}`, lapsed = false, events = [] } = {}) => ({
  attributes: {
    lei: lei(n),
    entity: {
      legalName: { name }, otherNames: other.map((text) => ({ name: text })), jurisdiction: place, status, registeredAs, creationDate: created, eventGroups: [{ events }],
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
  assert.equal(normalName("Exemplo S.A."), normalName("EXEMPLO S A"));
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

test("reads founding dates written as local midnight", async () => {
  for (const [created, day] of [["1937-08-26T15:00:00Z", "1937-08-27"], ["1998-09-04T07:00:00Z", "1998-09-04"], ["1937-05-27T23:00:00Z", "1937-05-28"], [null, null]]) {
    mock.restoreAll();
    gleif(record(1, "EXAMPLE PLC", { created }));
    assert.equal((await ask("Example plc")).incorporated, day);
  }
});

test("keeps to the place asked about", async () => {
  gleif(record(1, "EXAMPLE INC", { place: "US-DE" }), record(2, "EXAMPLE INC", { place: "US-NV" }));
  assert.equal((await ask("Example Inc", "Delaware")).lei, lei(1));
  await assert.rejects(ask("Example Inc", "Texas"), { status: 404 });
  await assert.rejects(ask("Example Inc", "US"), { status: 422 });
});

test("finds a name with its legal form written the other way, or in translation", async () => {
  mockFetch({ "api.gleif.org": ({ searchParams }) => {
    const legal = searchParams.get("filter[entity.legalName]");
    if (legal === "example aktiengesellschaft") return json({ data: [record(5, "EXAMPLE AKTIENGESELLSCHAFT", { place: "DE" })] });
    if (searchParams.get("filter[entity.names]") === "Sample Motor Corporation") return json({ data: [record(6, "見本自動車株式会社", { place: "JP", other: ["SAMPLE MOTOR CORPORATION"] })] });
    return json({ data: [] });
  } });
  assert.equal((await ask("Example AG", "Germany")).lei, lei(5));
  assert.equal((await ask("Sample Motor Corporation", "Japan")).lei, lei(6));
  assert.deepEqual(["X Ltd.", "X Limited", "X"].map(otherForm), ["x limited", "x ltd", null]);
});

test("says where a company is when the place is wrong", async () => {
  gleif(record(1, "EXAMPLE INC", { place: "US-TX" }));
  const found = await ask("Example Inc.", "Delaware");
  assert.deepEqual([found.in_asked_jurisdiction, /^Not in Delaware: GLEIF lists it in US-TX/.test(found.answer)], [false, true]);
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
  assert.deepEqual([missing.status, missing.body.code], [200, "not_found"]);
  assert.match(missing.body.answer, /doesn't show that the company is unregistered/);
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

const FR = { siren: "111222333", nom_raison_sociale: "EXEMPLE", nature_juridique: "5599", etat_administratif: "A", date_creation: "1966-01-01", siege: { adresse: "1 RUE TEST 75001 PARIS" } };
test("reads the national register first where there is one", async () => {
  const calls = mockFetch({
    "recherche-entreprises.api.gouv.fr": () => json({ results: [FR, { ...FR, siren: "999888777", nom_raison_sociale: "EXEMPLE JEAN", nature_juridique: "1000" }] }),
    "data.brreg.no": (url) => (url.pathname.endsWith("/123456789") ? json({ organisasjonsnummer: "123456789", navn: "PRØVE ASA", organisasjonsform: { kode: "ASA" }, konkurs: true, underAvvikling: false, stiftelsesdato: "1972-09-18", forretningsadresse: { adresse: ["Testveien 1"], postnummer: "0001", poststed: "OSLO", landkode: "NO" } }) : json({ page: { totalElements: 0 } })),
    "avoindata.prh.fi": () => json({ companies: [{ businessId: { value: "1234567-8" }, names: [{ name: "Malli Oyj", type: "1" }], tradeRegisterStatus: "1", registrationDate: "1896-12-19", companySituations: [], addresses: [{ type: 1, street: "Testikatu", buildingNumber: "7", postCode: "02610", postOffices: [{ city: "ESPOO", languageCode: "1" }] }] }] }),
    "ares.gov.cz": () => json({ ekonomickeSubjekty: [{ ico: "12345678", obchodniJmeno: "Vzor, a. s.", pravniForma: "121", datumVzniku: "1992-05-06", sidlo: { textovaAdresa: "Testova 1, Praha" } }, { ico: "87654321", obchodniJmeno: "Vzor Recyklace, s.r.o.", pravniForma: "112" }] }),
    "api.gleif.org": () => json({ data: [] }),
  });
  const french = await ask("Exemple SA", "France");
  assert.deepEqual([french.active, french.registration_id, french.source, french.lei], [true, "111222333", "Annuaire des Entreprises", null]);
  assert.match(french.answer, /^Yes\. EXEMPLE is active in France's register \(SIREN 111222333\)/);
  const bankrupt = await ask("123 456 789", "Norway");
  assert.deepEqual([bankrupt.active, bankrupt.incorporated], [false, "1972-09-18"]);
  assert.match(bankrupt.answer, /^No\. PRØVE ASA is not active \(bankrupt\)/);
  assert.equal((await ask("Malli Oyj", "Finland")).registered_address, "Testikatu 7, 02610 ESPOO");
  assert.equal((await ask("Vzor a.s.", "Czech Republic")).registration_id, "12345678");
  assert.ok(calls.every((url) => url.hostname !== "api.gleif.org"));
  await assert.rejects(ask("Exemple Jean", "France"), { status: 404, message: /Neither/ });
  await assert.rejects(ask("Ukjent AS", "Norway"), { status: 404 });
});

test("falls back to the global index when a national register is down, without claiming a miss", async () => {
  mockFetch({ "api.gleif.org": (url) => json({ data: url.search.includes("EXEMPLE") ? [record(7, "EXEMPLE", { place: "FR" })] : [] }) });
  assert.equal((await ask("EXEMPLE", "France")).lei, lei(7));
  await assert.rejects(ask("Autre", "France"), { status: 503 });
});

test("picks one national record or none", () => {
  const row = (id, name, active = true) => ({ id, name, active });
  assert.equal(pick([row("1", "EQUINOR ASA"), row("2", "EQUINOR ENERGY AS")], "Equinor ASA").id, "1");
  assert.equal(pick([row("1", "DANONE", false), row("2", "DANONE")], "Danone").id, "2");
  assert.equal(pick([row("1", "NOVA AS"), row("2", "NOVA AS")], "Nova AS"), null);
  assert.equal(pick([row("1", "NOVA HOLDING AS")], "Nova AS"), null);
  assert.equal(pick([row("1", "NOVA SARL")], "Nova SAS"), null);
});
