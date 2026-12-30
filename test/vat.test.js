import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import service from "../miners/vat/index.js";
import { checkVat, parseVat, sameName } from "../miners/vat/vies.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const vies = (body) => mockFetch({ "ec.europa.eu": () => json(body) });

test("reads numbers however they are written", () => {
  const cases = { "FR 27 552 032 534": "FR27552032534", "vat no. IE6388047V": "IE6388047V", "GR123456789": "EL123456789", "PL-526-025-09-95": "PL5260250995", "DE129273398": "DE129273398", "NL 0012.34.567.B01": "NL001234567B01" };
  for (const [text, full] of Object.entries(cases)) { const { code, number } = parseVat(text); assert.equal(`${code}${number}`, full, text); }
  assert.deepEqual(parseVat("129273398", "Is the German firm's VAT number 129273398 valid?"), { code: "DE", number: "129273398" });
  for (const text of ["GB220430231", "US123456789", "CHE116281710"]) assert.throws(() => parseVat(text), { status: 422 }, text);
  for (const text of ["129273398", "", "!!", "../../x"]) assert.throws(() => parseVat(text), { status: 400 }, text);
});

test("reports the register's verdict, holder and any name mismatch", async () => {
  const calls = vies({ isValid: true, userError: "VALID", name: "EXEMPLE SA", address: ".\n59 RUE TEST\n75009 PARIS" });
  const good = await checkVat({ vendor: "Exemple", vat_number: "FR27552032534" });
  assert.deepEqual([good.valid, good.name_matches, good.registered_address], [true, true, "59 RUE TEST, 75009 PARIS"]);
  assert.equal(calls[0].pathname, "/taxation_customs/vies/rest-api/ms/FR/vat/27552032534");
  const other = await checkVat({ vendor: "Another Firm", vat_number: "FR27552032534" });
  assert.deepEqual([other.valid, other.name_matches], [true, false]);
  assert.match(other.answer, /^FR27552032534 is a valid VAT number in France, but it is registered to EXEMPLE SA, which doesn't look like Another Firm/);
  mock.restoreAll();
  vies({ isValid: false, userError: "INVALID", name: "---", address: "---" });
  const bad = await checkVat({ vendor: "Exemple", vat_number: "IT00000000000" });
  assert.deepEqual([bad.valid, bad.registered_name], [false, null]);
});

test("doesn't share a name the country keeps back", async () => {
  vies({ isValid: true, userError: "VALID", name: "---", address: "---" });
  const { valid, registered_name, name_matches, answer } = await checkVat({ vendor: "Beispiel AG", vat_number: "DE129273398" });
  assert.deepEqual([valid, registered_name, name_matches], [true, null, null]);
  assert.match(answer, /Germany doesn't share the holder's name/);
});

test("says no to a wrong format without asking, and can't tell when a register is down", async () => {
  const calls = vies({ isValid: false, userError: "MS_UNAVAILABLE" });
  assert.equal((await checkVat({ vendor: "X", vat_number: "DE12345" })).valid, false);
  assert.equal(calls.length, 0);
  await assert.rejects(checkVat({ vendor: "X", vat_number: "DE129273398" }), { status: 503 });
  mock.restoreAll();
  vies({ isValid: true, userError: "TIMEOUT" });
  await assert.rejects(checkVat({ vendor: "X", vat_number: "DE129273398" }), { status: 503 });
});

test("checks Norwegian numbers, and British check digits", async () => {
  mockFetch({ "data.brreg.no": (url) => (url.pathname.endsWith("/923609016") ? json({ navn: "EXEMPEL ASA", registrertIMvaregisteret: true, forretningsadresse: { adresse: ["Gate 1"], postnummer: "0150", poststed: "OSLO" } }) : json({}, 404)) });
  const good = await checkVat({ vendor: "Exempel", vat_number: "NO 923 609 016 MVA" });
  assert.deepEqual([good.valid, good.vat_number, good.registered_name, good.registered_address], [true, "NO923609016MVA", "EXEMPEL ASA", "Gate 1, 0150 OSLO"]);
  assert.equal((await checkVat({ vendor: "Exempel", vat_number: "NO999999999" })).valid, false);
  assert.equal((await checkVat({ vendor: "Shop Ltd", vat_number: "GB220430232" })).valid, false);
  await assert.rejects(checkVat({ vendor: "Shop Ltd", vat_number: "GB220430231" }), { status: 422 });
});

test("reads the number from the question when the field can't be read", async () => {
  vies({ isValid: true, userError: "VALID", name: "EXEMPLE", address: "X" });
  const query = new URLSearchParams({ vendor: "Exemple", vat_number: "not given", question: "Can we book Exemple's invoice? Its number is FR27552032534." });
  assert.deepEqual((await call(service, get(`/v1/vat?${query}`))).body.vat_number, "FR27552032534");
});

test("compares names without their legal form", () => {
  assert.equal(sameName("Orange Polska S.A.", "ORANGE POLSKA SPÓŁKA AKCYJNA"), true);
  assert.equal(sameName("Danone", "DANONE"), true);
  assert.equal(sameName("Nordic Operation OÜ", "Nordic Operations OÜ (Representative of VAT Group)"), true);
  assert.equal(sameName("Nordic Operation OÜ", "Nordic Holdings OÜ (Representative of VAT Group)"), false);
  assert.equal(sameName("Acme GmbH", "Other GmbH"), false);
  assert.equal(sameName("Alpha", "ΑΛΦΑ ΑΕ"), null);
});

test("answers over HTTP", async () => {
  vies({ isValid: true, userError: "VALID", name: "EXEMPLE", address: "X" });
  const { status, body } = await call(service, get("/v1/vat?vendor=Exemple&vat_number=FR27552032534"));
  assert.deepEqual([status, body.valid], [200, true]);
});
