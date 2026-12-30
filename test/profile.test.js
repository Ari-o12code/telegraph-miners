import assert from "node:assert/strict";
import { countriesFor } from "../miners/profile/register.js";
import test from "node:test";
import { bare, fromTable, plain } from "../miners/profile/find.js";
import { fromBox } from "../miners/profile/about.js";
import { profile, readAsk } from "../miners/profile/wikidata.js";
import { json, mockFetch } from "./helpers.js";

test("reads the company or domain out of a question", () => {
  assert.deepEqual(readAsk("https://www.stripe.com/pricing"), { domain: "stripe.com", name: "stripe" });
  assert.equal(readAsk("How many people work for Toyota?").name, "Toyota");
  assert.equal(readAsk("Siemens AG").name, "Siemens AG");
  assert.throws(() => readAsk("?"), /Name a company/);
});

test("company names match without their legal ending or accents", () => {
  assert.equal(bare("Shopify, Inc."), "Shopify");
  assert.equal(plain("Nestlé & Co's"), "nestle and cos");
  assert.equal(fromTable({ name: "nestle sa" }).name, "Nestlé");
  assert.equal(fromTable({ name: "LEGO" }).name, "The Lego Group");
  assert.equal(fromTable({ domain: "shopify.com", name: "shopify" }).name, "Shopify");
  assert.match(fromTable({ domain: "zoom.us", name: "zoom" }).name, /Zoom Communications/);
  assert.equal(fromTable({ name: "Zzyqplon Widgets" }), null);
});

test("a listed company is answered without a lookup", async () => {
  mockFetch({});
  const found = await profile({ company: "Siemens" });
  assert.match(found.headquarters, /Germany$/);
  assert.equal(found.domain, "siemens.com");
  assert.ok(found.employee_count > 100_000 && found.employees_as_of > 2018);
  assert.match(found.answer, /^Siemens is a German .*Industry: .*Headquarters: Munich.*Employees: \d{3},\d{3} \(\d{4}\)/);
});

test("an unlisted company is looked up, and an unknown one is refused", async () => {
  const claim = (value) => [{ rank: "normal", mainsnak: { snaktype: "value", datavalue: { value } } }];
  mockFetch({ "www.wikidata.org": (url) => {
    const query = new URL(url).searchParams;
    if (query.get("action") === "wbsearchentities") return json({ search: query.get("search").startsWith("Quorvane") ? [{ id: "Q1", description: "software company" }] : [] });
    if (query.get("props") === "labels") return json({ entities: { Q2: { labels: { en: { value: "Lagos" } } }, Q3: { labels: { en: { value: "software industry" } } } } });
    return json({ entities: { Q1: { labels: { en: { value: "Quorvane" } }, descriptions: { en: { value: "software company" } }, sitelinks: {}, claims: { P159: claim({ id: "Q2" }), P452: claim({ id: "Q3" }), P1128: claim({ amount: "+410" }) } } } });
  } });
  const found = await profile({ company: "Quorvane" });
  assert.deepEqual([found.headquarters, found.industry, found.employee_count], ["Lagos", "software industry", 410]);
  await assert.rejects(profile({ company: "Zzyqplon Widgets 48151" }), /found no company/);
});

test("adds what the company does from its own page, and only from that", async () => {
  const page = (title, extract) => ({ "en.wikipedia.org": () => json({ query: { pages: { 1: { title, extract } } } }) });
  mockFetch(page("Shopify", "Shopify Inc. (SHOP-if-eye) is a Canadian company that runs online shops for retailers. It was founded in 2006."));
  assert.match((await profile({ company: "Shopify" })).answer, /In more detail: Shopify Inc\. is a Canadian company that runs online shops for retailers\. It was founded in 2006\.$/);
  mockFetch(page("Siemens (surname)", "Siemens is a family name."));
  assert.doesNotMatch((await profile({ company: "Siemens" })).answer, /In more detail/);
});

test("takes staff, seat and chief from the page's facts box when they are newer", async () => {
  const box = "{{Infobox company\n| name = Shopify Inc.\n| industry = [[E-commerce]]\n| key_people = {{plainlist|\n* Ada Obi ([[CEO]])\n* Ben Roe (chair)}}\n| hq_location_city = \n| hq_location = [[Halifax]], Canada\n| num_employees = 9,150 (2031)\n}}";
  mockFetch({ "en.wikipedia.org": () => json({ query: { pages: { 1: { title: "Shopify", extract: "Shopify Inc. is a Canadian company that runs online shops.", revisions: [{ slots: { main: { "*": box } } }] } } } }) });
  const found = await profile({ company: "Shopify" });
  assert.deepEqual([found.employee_count, found.employees_as_of, found.headquarters, found.chief_executive], [9150, 2031, "Halifax, Canada", "Ada Obi"]);
  assert.deepEqual(fromBox("num employees: 300+; num employees year: 2024; headquarters location: Remote; key people: Ann Lee (Former CEO)"), { staff: { count: 300, year: 2024 }, seat: null, industry: null, chief: null });
});

test("a small company's country comes from the question, then from its legal form", () => {
  assert.deepEqual(countriesFor("Acme Tools B.V.", "Who is Acme Tools B.V., NL?"), ["NL"]);
  assert.deepEqual(countriesFor("Acme Tools Ltd", "Acme Tools Ltd in Ireland"), ["IE"]);
  assert.deepEqual(countriesFor("Acme Tools GmbH", "Acme Tools GmbH"), ["DE", "AT", "CH"]);
  assert.deepEqual(countriesFor("Acme Tools", "Who is Acme Tools?"), []);
});
