import assert from "node:assert/strict";
import { test } from "node:test";
import { returnPolicy } from "../miners/returns/policy.js";
import { SHOPS } from "../miners/returns/shops.js";

const ask = (retailer, question = "") => returnPolicy({ retailer, question }, Date.parse("2026-12-30T12:00:00Z"));

test("returns: every shop is found by its own name", () => {
  for (const { name } of SHOPS) assert.equal(ask(name).retailer, name);
});

test("returns: gives the window for the goods named", () => {
  assert.equal(ask("Target").return_window_days, 90);
  assert.equal(ask("Costco").return_window_days, null);
  assert.equal(ask("Costco", "How long do I have to return a TV to Costco?").return_window_days, 90);
  assert.match(ask("Home Depot", "Can I return a refrigerator to Home Depot after a week?").answer, /^No\. .*48 hours/);
});

test("returns: works out dates, with the holiday extension", () => {
  assert.equal(ask("Best Buy", "I bought a laptop at Best Buy on 1 December 2026. What's the last day to return it?").last_return_date, "2027-01-15");
  assert.match(ask("Gap", "Is it too late to return jeans to Gap that I bought 5 weeks ago?").answer, /^Yes\. /);
  assert.match(ask("store", "The policy allows returns within 30 days. I bought it on 3 November 2026. Can I return it on 1 December 2026?").answer, /^Yes\. /);
});

test("returns: checks a claim, compares shops and doesn't guess", () => {
  assert.match(ask("Amazon", "Is Amazon's return window 60 days?").answer, /^No\. .*30 days, not 60 days/);
  assert.match(ask("Target or IKEA", "Which has the longer return window, Target or IKEA?").answer, /^IKEA has the longer/);
  const unknown = ask("Bob's Corner Hardware");
  assert.deepEqual([unknown.verified, unknown.return_window_days], [false, null]);
});

test("returns: a yes or no comes first when one is asked for", () => {
  assert.match(ask("Old Navy", "I washed the shirt from Old Navy. Will they still take it?").answer, /^Not usually/);
  assert.match(ask("IKEA", "Can I return a plant to IKEA?").answer, /^No, not usually/);
  assert.match(ask("Target", "Can I return a blender to Target?").answer, /^Yes, within 90 days/);
  assert.equal(ask("Decathlon").return_window_days, 30);
});
