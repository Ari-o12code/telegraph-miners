import assert from "node:assert/strict";
import { test } from "node:test";
import { readArea, stateOfZip } from "../miners/carriers/areas.js";
import { givenArea, serviceability } from "../miners/carriers/check.js";

const ask = (carrier, area, question = "") => serviceability({ carrier, area, question });

test("carriers: reads postal codes from several countries", () => {
  for (const [zip, state] of [["60614", "IL"], ["99501", "AK"], ["00901", "PR"], ["96349", "AP"], ["00000", null]]) assert.equal(stateOfZip(zip), state);
  assert.equal(readArea("HS1 2AA", "").remote, true);
  assert.equal(readArea("M5V 2T6", "").country, "CA");
  assert.equal(readArea("10115 Berlin, Germany", "").country, "DE");
});

test("carriers: says yes, no and only in part", () => {
  assert.equal(ask("UPS", "60614").serviceable, true);
  assert.equal(ask("OnTrac", "59801").serviceable, false);
  assert.equal(ask("FedEx", "Moscow, Russia").serviceable, false);
  assert.match(ask("UPS", "PO Box 1200, Austin, TX 78767").answer, /street address/);
  assert.match(ask("FedEx", "APO AE 09012").answer, /^No\. /);
  assert.match(ask("", "", "Can FedEx deliver to a PO box?").answer, /^Mostly not\. /);
});

test("carriers: judges areas written in the question", () => {
  assert.equal(givenArea("Our courier serves ZIP codes 30000-30399 and 31100-31199. Is 30218 covered?").serviceable, true);
  assert.equal(givenArea("We cover CA, NV, AZ and OR. Do we serve TX?").serviceable, false);
  assert.equal(givenArea("Delivery is within 25 miles of the depot. The customer is 30 km away. Can it deliver?").serviceable, true);
});

test("carriers: lists carriers for a place and owns up to one it doesn't know", () => {
  assert.match(ask("", "96815", "Which carriers deliver to 96815?").answer, /^UPS, FedEx, USPS/);
  assert.equal(ask("Nowhere Couriers", "Denver, CO").serviceable, null);
  assert.throws(() => ask("", "", "Hello there"), /Name the carrier/);
});

test("carriers: answers denied claims, weekends and small territories", () => {
  assert.match(ask("", "", "A forum says UPS doesn't deliver to Halifax, Canada. Is that true?").answer, /^No, that isn't right/);
  assert.match(ask("", "", "Does FedEx deliver to 80202 on Sundays?").answer, /^FedEx brings Home Delivery at weekends/);
  assert.match(ask("", "96799").area, /American Samoa/);
  assert.match(ask("", "", "Do FedEx and DHL Express ship to North Korea?").answer, /^Neither FedEx nor DHL Express/);
});
