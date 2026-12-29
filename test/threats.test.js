import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { checkHash, checkIndicator, checkUrl, parseIndicator, parseUrl } from "../miners/threats/check.js";
import service from "../miners/threats/index.js";
import { inBlock } from "../miners/threats/lists.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const NOW = Date.parse("2026-12-28T20:00:00Z");
const keep = (key, ttl, load) => load();
const MD5 = "44d88612fea8a8f36de82e1278abb02f";
const dns = (records, type = 1, status = 0) => json({ Status: status, Answer: records.map((data) => ({ type, data })) });
const drop = Array.from({ length: 120 }, (_, i) => `{"cidr":"100.${i}.0.0/16"}`).join("\n");

function lists({ blocked = [], phish = ["https://bad.test/login"], feeds = {}, bl = [], feodo = [], down = [], malware = null, gone = false } = {}) {
  const up = (host, answer) => (down.includes(host) ? {} : { [host]: answer });
  return mockFetch({
    ...up("security.cloudflare-dns.com", ({ searchParams }) => dns(blocked.includes(searchParams.get("name")) ? ["0.0.0.0"] : ["93.184.1.1"])),
    ...up("cloudflare-dns.com", ({ searchParams }) => {
      const name = searchParams.get("name");
      if (name.endsWith("bl.blocklist.de")) return dns(bl.includes(name) ? ["127.0.0.10"] : [], 1, bl.includes(name) ? 0 : 3);
      if (name.endsWith("hash.cymru.com")) return malware ? dns([`"${malware}"`], 16) : dns([], 16, 3);
      return gone ? dns([], 1, 3) : dns(["93.184.1.1"]);
    }),
    ...up("raw.githubusercontent.com", () => new Response(`${phish.join("\n")}\n`)),
    ...up("isc.sans.edu", () => json({ ip: { number: "x", threatfeeds: feeds } })),
    ...up("www.spamhaus.org", () => new Response(drop)),
    ...up("feodotracker.abuse.ch", () => json(feodo.map((ip_address) => ({ ip_address })))),
  });
}

test("reads indicators, also when written so they can't be clicked", () => {
  const cases = { "8.8.8.8": "ip", "8[.]8[.]8[.]8": "ip", "example.com": "domain", "hxxps://bad[.]test/login": "url", [MD5]: "hash", [`md5: ${MD5.toUpperCase()}`]: "hash", ["a".repeat(64)]: "hash", "me@example.com": "domain", "Is 8.8.8.8 a known attacker?": "ip", "Has CVE-2021-44228 been exploited?": "cve" };
  for (const [text, kind] of Object.entries(cases)) assert.equal(parseIndicator(text).kind, kind, text);
  for (const text of ["", "hello there", "a".repeat(33)]) assert.throws(() => parseIndicator(text), { status: 400 }, text);
  assert.throws(() => parseIndicator("2001:db8::1"), { status: 422 });
  for (const text of ["ftp://x.test", "javascript:alert(1)", "http://", "localhost"]) assert.throws(() => parseUrl(text), { status: 400 }, text);
});

test("flags a listed address and explains one that is only a Tor node", async () => {
  const seen = { lastseen: "2026-12-27" };
  lists({ feeds: { blocklistde22: seen } });
  const bad = await checkIndicator({ indicator: "185.1.2.3" }, keep, NOW);
  assert.deepEqual([bad.malicious, bad.listed_by.join()], [true, "SANS ISC threat feeds"]);
  mock.restoreAll();
  lists({ feeds: { torexit: seen, mastodon: seen, blocklistde22: { lastseen: "2025-01-01" } } });
  const tor = await checkIndicator({ indicator: "185.1.2.3" }, keep, NOW);
  assert.equal(tor.malicious, false);
  assert.match(tor.answer, /^No\..*Tor exit, which is not abuse by itself.*not proof/);
  assert.equal((await checkIndicator({ indicator: "100.5.6.7" }, keep, NOW)).malicious, true);
  assert.equal(inBlock("100.6.6.7", "100.5.0.0/16"), false);
});

test("won't look up private addresses", async () => {
  const calls = lists();
  for (const ip of ["10.0.0.1", "127.0.0.1", "169.254.169.254"]) await assert.rejects(checkIndicator({ indicator: ip }, keep, NOW), { status: 422 }, ip);
  await assert.rejects(checkUrl({ url: "http://192.168.1.1/admin" }, keep, NOW), { status: 422 });
  assert.equal(calls.length, 0);
});

test("gives a verdict on a web address without opening it", async () => {
  const calls = lists({ blocked: ["worse.test"] });
  const phish = await checkUrl({ url: "https://bad.test/login/" }, keep, NOW);
  assert.deepEqual([phish.verdict, phish.detections], ["Malicious", 1]);
  assert.equal((await checkUrl({ url: "https://worse.test/" }, keep, NOW)).verdict, "Malicious");
  assert.deepEqual([(await checkUrl({ url: "https://bad.test/about" }, keep, NOW)).verdict, (await checkUrl({ url: "example.com" }, keep, NOW)).verdict], ["Suspicious", "Safe"]);
  assert.ok(calls.every(({ hostname }) => !hostname.endsWith(".test")));
  mock.restoreAll();
  lists({ gone: true });
  assert.equal((await checkUrl({ url: "https://nowhere.test" }, keep, NOW)).verdict, "Unknown");
});

test("says nothing is safe when too many lists are down", async () => {
  lists({ down: ["isc.sans.edu", "www.spamhaus.org"] });
  await assert.rejects(checkIndicator({ indicator: "8.8.8.8" }, keep, NOW), { status: 503 });
  mock.restoreAll();
  lists({ down: ["raw.githubusercontent.com"] });
  assert.equal((await checkUrl({ url: "https://example.com" }, keep, NOW)).verdict, "Safe");
});

test("reads the malware registry", async () => {
  lists({ malware: "1700000000 86" });
  const known = await checkHash({ indicator: MD5 });
  assert.deepEqual([known.malicious, known.detection_pct, known.type], [true, 86, "MD5"]);
  mock.restoreAll();
  const calls = lists();
  const unknown = await checkHash({ indicator: "ab".repeat(32) });
  assert.equal(unknown.malicious, false);
  assert.match(unknown.answer, /no record.*not proof/);
  assert.ok(calls[0].searchParams.get("name").split(".").every((label) => label.length <= 63));
  await assert.rejects(checkHash({ indicator: "example.com" }), { status: 400 });
});

test("answers over HTTP", async () => {
  lists();
  const { status, body } = await call(service, get("/v1/url?url=https://example.com"));
  assert.deepEqual([status, body.verdict], [200, "Safe"]);
});

test("knows threat groups and malware families by name", async () => {
  for (const [text, kind, id] of [["APT28", "actor", "G0007"], ["Fancy Bear", "actor", "G0007"], ["Is Lazarus Group a threat actor?", "actor", "G0032"], ["malware: Emotet", "malware", "S0367"]]) {
    const found = parseIndicator(text);
    assert.deepEqual([found.kind, found.value.id], [kind, id], text);
  }
  assert.equal((await checkIndicator({ indicator: "APT28" }, keep, NOW)).malicious, true);
});
