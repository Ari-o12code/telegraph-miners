// Runs the built miners inside workerd, the runtime Cloudflare uses.
import assert from "node:assert/strict";
import net from "node:net";
import { join } from "node:path";
import { after, test } from "node:test";
import { build } from "esbuild";
import { Miniflare, Response as MfResponse, convertV4MiniflareOptions } from "miniflare";
import { H15, NYFED, PMMS, nvd, nvdScore } from "./fixtures/upstreams.js";

const root = new URL("..", import.meta.url).pathname;
const cleanup = [];
after(async () => { for (const step of cleanup.reverse()) await step(); });



const bundle = async (entry) => {
  const { outputFiles } = await build({ entryPoints: [join(root, entry)], bundle: true, format: "esm", write: false, external: ["cloudflare:*"] });
  return outputFiles[0].text;
};
const answers = {
  "services.nvd.nist.gov": () => MfResponse.json(nvd("CVE-2024-3094", { cvssMetricV31: [nvdScore(10)] })),
  "www.federalreserve.gov": () => new MfResponse(H15),
  "www.freddiemac.com": () => new MfResponse(PMMS),
  "markets.newyorkfed.org": () => MfResponse.json(NYFED),
  "api.worldbank.org": () => MfResponse.json([{ lastupdated: "2026-12-10" }, [{ indicator: { id: "SL.UEM.TOTL.ZS" }, date: "2024", value: 3.014 }]]),
  "nasstatus.faa.gov": () => new MfResponse(`<AIRPORT_STATUS_INFORMATION><Update_Time>${new Date().toUTCString()}</Update_Time></AIRPORT_STATUS_INFORMATION>`),
  "ethereum-rpc.publicnode.com": () => MfResponse.json([{ id: 0, result: "0x3b9aca00" }, { id: 1, result: { number: "0x10", timestamp: "0x694a0000" } }]),
  "mempool.space": (url) => (url.pathname.includes("block-height") ? new MfResponse("a".repeat(64)) : MfResponse.json({ id: "a".repeat(64), height: 840000, difficulty: 86388558925171.02, timestamp: 1713571767, extras: { reward: 4075178760 } })),
  "api.gleif.org": () => MfResponse.json({ data: [{ attributes: { lei: "TEST0000000000000001", entity: { legalName: { name: "EXAMPLE PLC" }, jurisdiction: "GB", status: "ACTIVE" }, registration: { status: "ISSUED" } } }] }),
  "api.osv.dev": () => MfResponse.json({ vulns: [{ id: "GHSA-a", database_specific: { severity: "HIGH" } }] }),
  "api.github.com": (url) =>
    MfResponse.json(
      /check-runs$/.test(url.pathname) ? { total_count: 1, check_runs: [{ name: "test", status: "completed", conclusion: "success" }] }
      : /status$/.test(url.pathname) ? { total_count: 0, statuses: [] }
      : { private: false, full_name: "o/r", sha: "a".repeat(40), parents: [] },
    ),
};
async function start(entry, limit = 100) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: await bundle(entry),
    compatibilityDate: "2026-12-01",
    ratelimits: { CALLER_LIMIT: { namespace_id: "1", simple: { limit, period: 60 } }, TOTAL_LIMIT: { namespace_id: "2", simple: { limit: 1000, period: 60 } } },
    outboundService: (request) => answers[new URL(request.url).hostname]?.(new URL(request.url)) ?? new MfResponse("", { status: 502 }),
  }));
  cleanup.push(() => mf.dispose());
  await mf.ready;
  return mf;
}

test("the CVE miner runs in workerd and its caller limit bites", async () => {
  const mf = await start("miners/cve/index.js", 3);
  const statuses = [];
  for (let i = 0; i < 5; i += 1) {
    const response = await mf.dispatchFetch("https://miner.test/v1/cvss?cve_id=CVE-2024-3094", { headers: { "cf-connecting-ip": "203.0.113.9" } });
    statuses.push(response.status);
    const body = await response.json();
    if (i === 0) assert.equal(body.cvss_score, 10);
  }
  assert.deepEqual(statuses, [200, 200, 200, 429, 429]);
});

test("the rates miner runs in workerd", async () => {
  const mf = await start("miners/rates/index.js");
  const response = await mf.dispatchFetch("https://miner.test/v1/rate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ rate: "SOFR" }) });
  const body = await response.json();
  // The fixture ages, so an honest refusal is right once it is too old.
  assert.ok(response.status === 200 ? body.rate_pct === 4.17 : /too old/.test(body.error), JSON.stringify(body));
});

test("the change and review miners run in workerd", async () => {
  const changes = await start("miners/changes/index.js");
  const patch = await changes.dispatchFetch(`https://miner.test/v1/patch?patch=o/r@${"a".repeat(40)}`);
  assert.equal((await patch.json()).passed, true);
  const review = await start("miners/review/index.js");
  const found = await review.dispatchFetch("https://miner.test/v1/review?target=npm%20lodash%204.17.15");
  assert.deepEqual([(await found.json()).vulnerability_count, found.status], [1, 200]);
});

test("the economy, mining, company, airports and chain miners run in workerd", async () => {
  const cases = {
    economy: ["/v1/indicator?indicator=unemployment%20rate&country=Nigeria", "rate_pct", 3.014],
    mining: ["/v1/hashprice?block_height=840000", "block_height", 840000],
    company: ["/v1/company?company=Example%20plc&jurisdiction=UK", "active", true],
    airports: ["/v1/disruption?route_or_flight=ATL", "disrupted", false],
    chain: ["/v1/gas?chain=ethereum", "gas_price_gwei", 1],
  };
  for (const [name, [path, field, value]] of Object.entries(cases)) {
    const mf = await start(`miners/${name}/index.js`);
    const body = await (await mf.dispatchFetch(`https://miner.test${path}`)).json();
    assert.equal(body[field], value, JSON.stringify(body));
  }
});

const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));

// Cloudflare answers 526 for a bad certificate and local workerd does not, so the 526 is a stand-in here.
test("the certificate check runs in workerd", async () => {
  const status = { "good.test": 200, "bad.test": 526, "odd.test": 525 };
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: await bundle("test/runtime/probe-worker.js"),
    compatibilityDate: "2026-12-01",
    outboundService: (request) => new MfResponse(null, { status: status[new URL(request.url).hostname] ?? 200 }),
  }));
  cleanup.push(() => mf.dispose());
  const ask = async (host, port) => (await mf.dispatchFetch(`https://miner.test/?host=${host}&port=${port}`)).json();
  const server = net.createServer((socket) => socket.on("error", () => {}));
  const open = await listen(server);
  cleanup.push(() => server.close());
  const spare = net.createServer();
  const shut = await listen(spare);
  await new Promise((resolve) => spare.close(resolve));
  assert.equal((await ask("localhost", open)).reached, true);
  assert.equal((await ask("localhost", shut)).reached, false);
  assert.deepEqual([(await ask("good.test", shut)).trusted, (await ask("bad.test", shut)).trusted, (await ask("odd.test", shut)).trusted], [true, false, null]);
});
