import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import service from "../miners/addresses/index.js";
import { opening, settle } from "../miners/addresses/locate.js";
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
