import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { TtlCache } from "../lib/cache.js";
import { createService } from "../lib/service.js";
import { fetchText } from "../lib/upstream.js";
import { call, get, mockFetch, openLimits } from "./helpers.js";

afterEach(() => mock.restoreAll());

const service = createService({
  about: { service: "test" },
  routes: {
    "/echo": { params: { word: { required: true, max: 10 }, extra: {} }, handle: (params) => ({ params }) },
    "/boom": { params: {}, handle: () => { throw new Error("secret detail sk-123"); } },
  },
});
const post = (body, type = "application/json") =>
  new Request("https://miner.test/echo", { method: "POST", headers: { "content-type": type }, body });

test("GET and POST both work and undeclared fields are dropped", async () => {
  assert.deepEqual((await call(service, get("/echo?word=hi&other=1"))).body, { params: { word: "hi" } });
  assert.deepEqual((await call(service, post('{"word":"hi","other":1}'))).body, { params: { word: "hi" } });
  assert.deepEqual((await call(service, post('{"word":5}'))).body, { params: { word: "5" } });
});

test("bad input is refused with a clear status", async () => {
  assert.equal((await call(service, get("/echo"))).status, 400);
  assert.equal((await call(service, get("/echo?word=12345678901"))).status, 400);
  assert.equal((await call(service, get("/echo?word=a%0Ab"))).status, 400);
  assert.equal((await call(service, post("{"))).status, 400);
  assert.equal((await call(service, post("[]"))).status, 400);
  assert.equal((await call(service, post('{"word":{}}'))).status, 400);
  assert.equal((await call(service, post('{"word":"a"}', "text/plain"))).status, 400);
  assert.equal((await call(service, post(JSON.stringify({ word: "x".repeat(20000) })))).status, 413);
  assert.equal((await call(service, get(`/echo?word=${"x".repeat(3000)}`))).status, 400);
  assert.equal((await call(service, get("/nope"))).status, 404);
  assert.equal((await call(service, new Request("https://miner.test/echo", { method: "DELETE" }))).status, 405);
});

test("an inherited property name is not a parameter", async () => {
  const odd = createService({ about: {}, routes: { "/x": { params: { constructor: { required: true } }, handle: () => ({}) } } });
  const request = new Request("https://miner.test/x", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal((await call(odd, request)).status, 400);
});

test("an unexpected error hides its message from the caller and the log", async () => {
  const log = mock.method(console, "error", () => {});
  const { status, body } = await call(service, get("/boom"));
  assert.equal(status, 500);
  assert.doesNotMatch(JSON.stringify(body), /secret|sk-123/);
  assert.equal(log.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(log.mock.calls[0].arguments), /secret|sk-123/);
});

test("limits refuse, and missing limit bindings fail closed", async () => {
  const no = { limit: async () => ({ success: false }) };
  assert.equal((await call(service, get("/echo?word=a"), { ...openLimits, CALLER_LIMIT: no })).status, 429);
  assert.equal((await call(service, get("/echo?word=a"), { ...openLimits, TOTAL_LIMIT: no })).status, 429);
  assert.equal((await call(service, get("/echo?word=a"))).status, 200);
  mock.method(console, "error", () => {});
  assert.equal((await call(service, get("/echo?word=a"), {})).status, 500);
});

test("responses carry the security headers", async () => {
  const { headers } = await call(service, get("/"));
  assert.equal(headers.get("x-content-type-options"), "nosniff");
  assert.match(headers.get("content-security-policy"), /default-src 'none'/);
});

test("upstream calls stay on the allow list, over https, without redirects", async () => {
  const calls = mockFetch({ "good.test": () => new Response("ok"), "moved.test": () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }) });
  const options = { hosts: ["good.test", "moved.test"], name: "Source" };
  assert.equal((await fetchText("https://good.test/a", options)).text, "ok");
  await assert.rejects(fetchText("https://evil.test/a", options), /allow list/);
  await assert.rejects(fetchText("http://good.test/a", options), /allow list/);
  await assert.rejects(fetchText("https://good.test:8443/a", options), /allow list/);
  assert.equal(calls.length, 1);
  await assert.rejects(fetchText("https://moved.test/a", options), { status: 503 });
  assert.equal(calls.length, 2);
});

test("an oversized upstream answer is cut off", async () => {
  mockFetch({ "good.test": () => new Response("x".repeat(2000)) });
  await assert.rejects(fetchText("https://good.test/a", { hosts: ["good.test"], name: "Source", maxBytes: 1000 }), { status: 503 });
});

test("a dropped or 5xx read is sent once more, and nothing else is", async () => {
  const ask = async (answers, extra = {}) => {
    let sent = 0;
    mock.method(globalThis, "fetch", async () => {
      const answer = answers[Math.min(sent++, answers.length - 1)];
      if (answer === "drop") throw new TypeError("connection failed");
      return new Response("ok", { status: answer });
    });
    const text = await fetchText("https://good.test/a", { hosts: ["good.test"], name: "Source", ...extra }).then((result) => result.text, (error) => error.status);
    return [text, sent];
  };
  assert.deepEqual(await ask([503, 200]), ["ok", 2]);
  assert.deepEqual(await ask(["drop", 200]), ["ok", 2]);
  assert.deepEqual(await ask([500]), [503, 2]);
  assert.deepEqual(await ask(["drop"]), [503, 2]);
  assert.deepEqual(await ask([429, 200]), [503, 1]);
  assert.deepEqual(await ask([400, 200]), [503, 1]);
  assert.deepEqual(await ask([503, 200], { method: "POST", body: "{}" }), [503, 1]);
});

test("a slow upstream times out", async () => {
  mock.method(globalThis, "fetch", (_, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))));
  const alive = setTimeout(() => {}, 1000);
  await assert.rejects(fetchText("https://good.test/a", { hosts: ["good.test"], name: "Source", timeoutMs: 20 }), { status: 503 });
  clearTimeout(alive);
});

test("the cache reuses, expires and never keeps a failure", async () => {
  let now = 0;
  let loads = 0;
  const cache = new TtlCache({ maxEntries: 2, now: () => now });
  const load = async () => ++loads;
  assert.equal(await cache.get("a", 10, load), 1);
  assert.equal(await cache.get("a", 10, load), 1);
  now = 11;
  assert.equal(await cache.get("a", 10, load), 2);
  await assert.rejects(cache.get("b", 10, async () => { throw new Error("down"); }));
  assert.equal(await cache.get("b", 10, load), 3);
  await cache.get("c", 10, load);
  assert.equal(cache.entries.size, 2);
});
