import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import service from "../miners/addresses/index.js";
import { locate, opening, settle } from "../miners/addresses/locate.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const ask = (ip, question) => call(service, get(`/v1/locate?${new URLSearchParams({ ip, ...(question ? { question } : {}) })}`)).then(({ body }) => body);
const said = (name, weight, code, city, lat, lon, more = {}) => ({ name, weight, code, city, region: null, lat, lon, asn: 1, isp: "Example", ...more });

test("databases that agree on an area outvote one that doesn't", () => {
  const found = settle([said("a", 1.5, "DE", "Munich", 48.1, 11.6), said("b", 1, "DE", "Berlin", 52.5, 13.4), said("c", 1, "DE", "Potsdam", 52.4, 13.06), said("d", 1, "FR", "Paris", 48.9, 2.3)]);
  assert.deepEqual([found.code, found.city, found.others, found.split], ["DE", "Berlin", ["Munich"], true]);
});

test("opens with yes or no when the question names a place", () => {
  const found = { code: "NG", city: "Lagos", region: "Lagos", isp: "MTN Nigeria" };
  assert.deepEqual(["Is it in Nigeria?", "Is it in Ghana?", "Is it in Lagos?", "Where is it?", "Is it in Ghana or Nigeria?"].map((question) => opening(question, found, [])), ["Yes, ", "No, ", "Yes, ", "", ""]);
});

test("answers from whichever databases reply", async () => {
  mockFetch({ "ipinfo.io": () => json({ country: "US", region: "California", city: "Mountain View", loc: "38.0088,-122.1175", org: "AS15169 Google LLC", timezone: "America/Los_Angeles", anycast: true }), "ipwho.is": () => json({ success: false }) });
  const found = await ask("8.8.8.8", "Is 8.8.8.8 in Germany?");
  assert.deepEqual([found.country, found.city, found.asn, found.anycast, found.sources], ["United States", "Mountain View", 15169, true, ["IPinfo"]]);
  assert.match(found.answer, /^No, 8\.8\.8\.8 is in the United States, near Mountain View, California\. The network is Google LLC \(AS15169\)\..*anycast/);
});

test("explains private and impossible addresses without asking anyone", async () => {
  const calls = mockFetch({});
  assert.match((await ask("192.168.0.1")).answer, /private address/);
  assert.match((await ask("300.1.1.1")).answer, /not a valid IP address/);
  assert.equal(calls.length, 0);
});

test("trusts a database with a town over one that only names a country, even when its copy agrees", async () => {
  mockFetch({ "ipinfo.io": () => json({}, 429), "api.ipapi.is": () => json({}, 429), "ipwho.is": () => json({ success: false }), "get.geojs.io": () => json({ country_code: "US", timezone: "America/Chicago" }), "api.country.is": () => json({ country: "US" }) });
  const files = { fetch: async () => new Response("NL|North Holland|Amsterdam|52.37|4.89\n\n0|0\n\n") };
  const { country, city } = await locate({ ip: "91.198.174.192" }, files);
  assert.deepEqual([country, city], ["Netherlands", "Amsterdam"]);
});
