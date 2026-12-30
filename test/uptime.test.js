import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { lengths, sayLength } from "../lib/duration.js";
import { pause } from "../lib/outside.js";
import { findTarget, patience, refusal } from "../lib/probe.js";
import { pageFor, pageNamed } from "../lib/statuspages.js";
import { judgeFigures } from "../miners/health/figures.js";
import { wanted } from "../miners/health/check.js";
import health from "../miners/health/index.js";
import { judgeWords } from "../miners/health/words.js";
import uptime from "../miners/uptime/index.js";
import { workOut } from "../miners/uptime/sums.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
Object.assign(patience, { pause: 1 });
pause.ms = 1;
const dns = (exists) => () => json(exists ? { Status: 0, Answer: [{ type: 1, data: "192.0.2.1" }] } : { Status: 3 });
const summary = (indicator, components = [], incidents = []) => () => json({ status: { indicator, description: indicator === "none" ? "All Systems Operational" : "Partial Outage" }, components, incidents });
const up = (target, question) => call(uptime, get(`/v1/uptime?${new URLSearchParams({ target, ...(question ? { question } : {}) })}`)).then(({ body }) => body);
const api = (name, question) => call(health, get(`/v1/health?${new URLSearchParams({ api: name, ...(question ? { question } : {}) })}`)).then(({ body }) => body);

test("reads lengths of time", () => {
  assert.deepEqual(lengths("2 hours and 10 minutes in the last 90 days, does that").map(({ seconds }) => seconds), [7800, 7_776_000]);
  assert.deepEqual(lengths("a 30-day month or an hour or 90s").map(({ seconds }) => seconds), [2_592_000, 3600, 90]);
  assert.equal(sayLength(7800), "2.2 hours");
});

test("works out uptime from figures given", () => {
  const pct = (text) => workOut(text)?.uptime_pct;
  assert.equal(pct("Down for 43 minutes in a 30-day month"), 99.90046);
  assert.equal(pct("3 outages of 10 minutes, 25 minutes and 1 hour this month"), 99.78009);
  assert.equal(pct("Out of 1,440 pings, 12 failed"), 99.16667);
  assert.equal(pct("The API was up for 719 hours out of 720 hours"), 99.86111);
  assert.match(workOut("How much downtime does 99.9% uptime allow per year?").answer, /^99\.9% uptime allows 8\.8 hours of downtime in 365 days/);
  assert.match(workOut("Did 20 minutes of downtime in November breach a 99.9% SLA?").answer, /^No, uptime was 99\.95/);
  for (const text of ["Is github.com up?", "Has api.stripe.com been down in the last 30 days?", "Check google.com every 5 minutes"]) assert.equal(workOut(text), null, text);
});

test("finds the address in a question, and refuses private ones", () => {
  assert.equal(findTarget("Is https://example.com/a?b=1, up?").href, "https://example.com/a?b=1");
  assert.equal(findTarget("is news.example.co.uk/live up.").href, "https://news.example.co.uk/live");
  assert.equal(findTarget("does server.js work"), null);
  for (const bad of ["http://localhost/", "http://127.0.0.1/", "http://[::1]/", "https://a.internal/", "https://user:pw@example.com/", "https://example.com:22/", "https://miner-cve.plain-checks.workers.dev/", "https://metadata/"]) assert.ok(refusal(new URL(bad)), bad);
  assert.equal(refusal(new URL("https://example.com/")), null);
});

test("knows whose status page to read", () => {
  assert.deepEqual([pageFor("api.github.com")?.name, pageFor("notgithub.com"), pageNamed("Is GitHub down?")?.name, pageNamed("a linear square"), pageNamed("Is the Python Package Index, PyPI, up?")?.name], ["GitHub", null, "GitHub", null, "Python and PyPI"]);
});

test("reports a site that answers as up", async () => {
  mockFetch({ "example.com": () => new Response("<html>", { headers: { "content-type": "text/html" } }), "cloudflare-dns.com": dns(true) });
  const found = await up("https://example.com", "Is example.com down?");
  assert.deepEqual([found.up, found.status, found.http_status, found.dns_resolves], [true, "up", 200, true]);
  assert.match(found.answer, /^No, example\.com is up\. It answered HTTP 200 OK in \d+ ms/);
});

test("follows redirects, but never to a private address", async () => {
  const calls = mockFetch({ "one.example.com": () => new Response(null, { status: 302, headers: { location: "http://127.0.0.1/admin" } }), "cloudflare-dns.com": dns(true) });
  assert.equal((await up("one.example.com")).http_status, 302);
  assert.ok(!calls.some(({ hostname }) => hostname === "127.0.0.1"));
});

test("asks twice, then looks from outside, before calling a site down", async () => {
  let tries = 0;
  const outside = ({ pathname }) => (pathname.startsWith("/check-result") ? json({ n1: [[0, 1.2, "timeout", null, null]] }) : json({ request_id: "abcd1234", nodes: { n1: ["de", "Germany"] } }));
  mockFetch({ "dead.example.org": () => { tries += 1; throw new TypeError("refused"); }, "cloudflare-dns.com": dns(true), "check-host.net": outside });
  const found = await up("dead.example.org", "Is dead.example.org up?");
  assert.deepEqual([found.up, found.http_status, tries], [false, null, 2]);
  assert.match(found.answer, /^No, dead\.example\.org is down\. The connection failed, twice.*1 probes in other places/);
});

test("pings a bare address from outside, and refuses a private one", async () => {
  const probes = ({ pathname }) => (pathname.endsWith("/measurements") ? json({ id: "abcd1234" }, 202) : json({ status: "finished", results: [{ probe: { city: "Lagos" }, result: { status: "finished", stats: { rcv: 3, avg: 11.6 } } }] }));
  mockFetch({ "api.globalping.io": probes });
  const found = await up("9.9.9.9", "Is 9.9.9.9 up?");
  assert.deepEqual([found.up, found.response_ms, found.checked_from], [true, 12, ["Lagos"]]);
  assert.match((await up("10.0.0.1")).answer, /private or reserved/);
});

test("says when a name doesn't exist", async () => {
  mockFetch({ "cloudflare-dns.com": dns(false) });
  assert.match((await up("nothing-here.example.net")).answer, /is down\. Its name doesn't exist in DNS/);
});

test("judges an API by its own answer and its owner's status page", async () => {
  mockFetch({ "api.github.com": () => json({ ok: true }), "cloudflare-dns.com": dns(true), "www.githubstatus.com": summary("none", [{ name: "API Requests", status: "operational" }]) });
  const fine = await api("https://api.github.com", "Is the GitHub API working?");
  assert.deepEqual([fine.healthy, fine.status_code, fine.valid_json], [true, 200, true]);
  assert.match(fine.answer, /^Yes, api\.github\.com is healthy\..*its API as operational/);
});

test("calls an API degraded when its owner says so", async () => {
  mockFetch({ "api.stripe.com": () => json({ error: {} }, 401), "cloudflare-dns.com": dns(true), "www.stripestatus.com": summary("major", [{ name: "API", status: "partial_outage" }], [{ name: "Elevated errors", status: "investigating", impact: "major" }]) });
  const found = await api("Stripe API");
  assert.deepEqual([found.healthy, found.status, found.incidents], [false, "degraded", ["Elevated errors"]]);
});

test("judges an API from figures alone", () => {
  assert.equal(judgeFigures("60 of the last 100 requests failed with HTTP 503").status, "down");
  assert.equal(judgeFigures("error rate of 0.02% and p95 latency of 180 ms").status, "healthy");
  assert.equal(judgeFigures("it answers in 8 seconds with status 200").status, "degraded");
  assert.equal(judgeFigures("Is the weather API any good?"), null);
});

test("judges an API from a result put into words", () => {
  const status = (text) => judgeWords(text)?.status;
  assert.deepEqual([
    "curl: (7) Failed to connect: Connection refused", "The nightly probe says: could not resolve host", 'Our endpoint returned {"status":"UP"}', "Result: status is degraded", "db status: ok, cache status: down, reported at noon", "It returned 204 with no errors", "Is it healthy?",
  ].map(status), ["down", "down", "healthy", "degraded", "degraded", undefined, undefined]);
});

test("says a private name can't be confirmed, without calling it", async () => {
  const calls = mockFetch({});
  const { body } = await call(health, get("/v1/health?api=https://billing.example.corp/live"));
  assert.deepEqual([body.healthy, body.status, calls.length], [null, "unknown", 0]);
  assert.match(body.answer, /^It can't be confirmed as healthy\. billing\.example\.corp is not a public name/);
});

test("opens with the one figure that was asked for", () => {
  const seen = { code: 204, ms: 88, json: false };
  assert.deepEqual(["Which status code does it send?", "How fast does it answer?", "Does it return valid JSON?", "Is it healthy?", "What is the status code, and is it healthy?"].map((question) => wanted(question, seen)), ["HTTP 204 No Content.", "88 ms.", "No, it does not return valid JSON.", "", ""]);
});

test("tells a missing server from a site's own error", async () => {
  mockFetch({ "dns.google": dns(true), "cloudflare-dns.com": dns(true), "gone.example.org": () => new Response("", { status: 526 }), "busy.example.org": () => new Response("", { status: 503 }) });
  const gone = await up("https://gone.example.org");
  assert.deepEqual([gone.status, gone.http_status, gone.response_ms], ["down", null, null]);
  assert.match(gone.answer, /Its TLS certificate isn't valid/);
  assert.equal((await up("https://busy.example.org")).http_status, 503);
});

test("gives the address and handshake times when asked, and trusts an outside view over a refusal", async () => {
  const probes = { status: "finished", results: [{ probe: { city: "Paris" }, result: { status: "finished", statusCode: 200, resolvedAddress: "192.0.2.1", timings: { total: 90, dns: 5, tcp: 12, tls: 20, firstByte: 40 } } }] };
  mockFetch({ "example.com": () => new Response("no", { status: 403 }), "cloudflare-dns.com": dns(true), "api.globalping.io": (url) => (url.pathname.endsWith("measurements") ? json({ id: "abcdef" }, 202) : json(probes)) });
  const found = await up("https://example.com/x", "Snapshot of https://example.com/x: status code, server IP and handshake time.");
  assert.deepEqual([found.http_status, found.remote_ip, found.tcp_handshake_ms, found.tls_handshake_ms], [200, "192.0.2.1", 12, 20]);
  assert.match(found.answer, /resolves to 192\.0\.2\.1\. Timed from Paris, .*TCP handshake 12 ms/);
});
