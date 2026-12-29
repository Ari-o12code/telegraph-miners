import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { oneApart, readAddress, registered, unpunycode } from "../miners/links/address.js";
import service from "../miners/links/index.js";
import { findLinks } from "../miners/links/scan.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const bad = (link) => readAddress(new URL(link)).bad.length > 0;

test("finds the part of a name that somebody registered", () => {
  assert.deepEqual(["www.example.com", "shop.example.co.uk", "a.b.example.com.ng", "example.org"].map(registered), ["example.com", "example.co.uk", "example.com.ng", "example.org"]);
});

test("reads encoded names and near spellings", () => {
  assert.equal(unpunycode("xn--pypal-4ve"), "pаypal");
  assert.equal(unpunycode("xn--mnchen-3ya"), "münchen");
  assert.deepEqual([["gogle", "google"], ["googel", "google"], ["goggle", "google"], ["google", "google"], ["giggles", "google"]].map(([a, b]) => oneApart(a, b)), [true, true, true, false, false]);
});

test("spots borrowed names", () => {
  for (const link of ["https://paypa1.com/signin", "https://secure-paypal-login.example/", "https://paypal.com.account-check.top/", "https://xn--pypal-4ve.com/", "https://rnicrosoft.com/", "https://gogle.com/", "https://netflix-billing.vercel.app/", "https://facebook.com@203.0.114.9/x", "http://gtbank-verify.com.ng/login", "https://apple-id-verify.info/", "http://45.9.20.11/setup.exe", "https://arnazon.com/deal"]) assert.ok(bad(link), link);
  for (const link of ["https://www.paypal.com/signin", "https://accounts.google.com/login", "https://github.com/nodejs/node", "https://apple-pie-recipes.com/", "https://chasewater.org.uk/", "https://upstate.edu/", "https://example.com/account/login", "https://aws.amazon.com/console", "https://en.wikipedia.org/wiki/Phishing", "https://nodejs.org/dist/node.exe", "https://groups.google.com/", "https://support.microsoft.com/account"]) assert.ok(!bad(link), link);
});

test("takes links out of a sentence and undoes defanging", () => {
  const found = (input) => findLinks(input).map(({ href }) => href);
  assert.deepEqual(found({ url: "hxxps://bad[.]example/a" }), ["https://bad.example/a"]);
  assert.deepEqual(found({ url: "Is https://example.com/x, safe?" }), ["https://example.com/x"]);
  assert.deepEqual(found({ url: "example.com", question: "Which is safer, example.com or example.org?" }), ["https://example.com/", "https://example.org/"]);
  assert.throws(() => findLinks({ url: "is it safe to click" }), { status: 400 });
});

const DNS = (blocked = [], missing = []) => (url) => {
  const name = url.searchParams.get("name");
  if (missing.includes(name)) return json({ Status: 3 });
  return json({ Status: 0, Answer: [{ type: 1, data: url.hostname.startsWith("security") && blocked.includes(name) ? "0.0.0.0" : "93.184.216.34" }] });
};
const born = (days) => json({ events: [{ eventAction: "registration", eventDate: new Date(Date.now() - (days + 0.5) * 86_400_000).toISOString() }] });
const sources = ({ blocked, missing, days = 4000, phish = "https://phish.example.net/a" } = {}) => ({
  "security.cloudflare-dns.com": DNS(blocked, missing), "cloudflare-dns.com": DNS(blocked, missing),
  "raw.githubusercontent.com": () => new Response(`${phish}\n`), "malware-filter.gitlab.io": () => new Response("# list\nlisted.example.net\n"),
  "data.iana.org": () => json({ services: [[["com", "net", "top"], ["https://rdap.registry.example/v1/"]]] }), "rdap.registry.example": () => born(days),
});
const ask = async (url, question) => (await call(service, get(`/v1/scan?${new URLSearchParams({ url, ...(question ? { question } : {}) })}`))).body;

test("gives a verdict with its reasons, and never opens the page", async () => {
  const seen = [];
  mockFetch(Object.fromEntries(Object.entries(sources({ blocked: ["evil.example.com"] })).map(([host, reply]) => [host, (url) => { seen.push(url.hostname); return reply(url); }])));
  const good = await ask("https://plain.example.com/", "Is https://plain.example.com/ safe to open?");
  assert.equal(good.safe, true);
  assert.match(good.answer, /^Yes\. https:\/\/plain\.example\.com\/ looks safe to visit: it is on none of 3 threat lists .* its domain is 10 years old\.$/);
  const evil = await ask("https://evil.example.com/", "Is https://evil.example.com/ malicious?");
  assert.deepEqual([evil.safe, evil.verdict], [false, "malicious"]);
  assert.match(evil.answer, /^Yes\. .* is not safe to visit: it is listed as a threat by Cloudflare's malware-blocking DNS\. Treat it as phishing or malware\.$/);
  assert.match((await ask("https://listed.example.net/x", "Can I click https://listed.example.net/x?")).answer, /^No\. .*malware-filter phishing list/);
  assert.match((await ask("https://phish.example.net/a")).answer, /^https:.*not safe.*OpenPhish/);
  assert.ok(!seen.includes("evil.example.com") && !seen.includes("plain.example.com"));
});

test("weighs a new domain, a missing host and a source that is down", async () => {
  mockFetch(sources({ days: 3 }));
  assert.match((await ask("https://verify-now.example.top/")).answer, /not safe to visit: its domain is only 3 days old/);
  assert.match((await ask("https://garden.shop-of-ours.com/")).answer, /looks safe .*registered only 3 days ago/);
  mock.restoreAll();
  mockFetch(sources({ missing: ["nowhere.example.top"] }));
  assert.equal((await ask("https://nowhere.example.top/")).safe, false);
  mock.restoreAll();
  mockFetch({ ...sources(), "security.cloudflare-dns.com": () => new Response("", { status: 500 }), "rdap.registry.example": () => new Response("", { status: 500 }) });
  assert.match((await ask("https://quiet.example.com/")).answer, /looks safe to visit: it is on none of 2 threat lists \(OpenPhish and the malware-filter phishing list\)\.$/);
});

test("follows a short link to its target without opening it", async () => {
  mockFetch({ ...sources(), "bit.ly": () => new Response(null, { status: 301, headers: { location: "https://paypa1.com/login" } }) });
  const { answer, safe, leads_to } = await ask("https://bit.ly/abc123");
  assert.deepEqual([safe, leads_to], [false, "https://paypa1.com/login"]);
  assert.match(answer, /The short link leads to https:\/\/paypa1\.com\/login\./);
});

test("judges two links at once and refuses a private address", async () => {
  mockFetch(sources());
  assert.match((await ask("https://github.com/a", "Which is safe, https://github.com/a or https://githup.com/a?")).answer, /^1 of 2 is not safe\. /);
  assert.match((await ask("http://192.168.1.1/admin")).answer, /private or reserved/);
});
