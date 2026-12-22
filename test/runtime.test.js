// Runs the built miners inside workerd, the runtime Cloudflare uses.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import tls from "node:tls";
import { build } from "esbuild";
import { H15, NYFED, PMMS, nvd, nvdScore } from "./fixtures/upstreams.js";

const root = new URL("..", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "miners-"));
const cleanup = [() => rmSync(dir, { recursive: true, force: true })];
after(async () => { for (const step of cleanup.reverse()) await step(); });

const openssl = (...args) => execFileSync("openssl", args, { cwd: dir, stdio: "pipe" });
openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.pem", "-subj", "/CN=Test CA", "-days", "3650");
// Miniflare reads its extra trusted roots once, on import.
process.env.NODE_EXTRA_CA_CERTS = join(dir, "ca.pem");
const { Miniflare, Response: MfResponse, convertV4MiniflareOptions } = await import("miniflare");

const bundle = async (entry) => {
  const { outputFiles } = await build({ entryPoints: [join(root, entry)], bundle: true, format: "esm", write: false, external: ["cloudflare:*"] });
  return outputFiles[0].text;
};
const answers = {
  "services.nvd.nist.gov": () => MfResponse.json(nvd("CVE-2024-3094", { cvssMetricV31: [nvdScore(10)] })),
  "www.federalreserve.gov": () => new MfResponse(H15),
  "www.freddiemac.com": () => new MfResponse(PMMS),
  "markets.newyorkfed.org": () => MfResponse.json(NYFED),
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

const CA_CONFIG = "[ca]\ndefault_ca=test\n[test]\ndir=.\nnew_certs_dir=.\ndatabase=index.txt\nserial=serial\ndefault_md=sha256\npolicy=any\n[any]\ncommonName=supplied\n";
function issue(name, subject, { from = "20260101000000Z", to = "20360101000000Z", selfSigned = false } = {}) {
  writeFileSync(join(dir, `${name}.ext`), `subjectAltName=DNS:${subject}\n`);
  writeFileSync(join(dir, "ca.cnf"), CA_CONFIG);
  writeFileSync(join(dir, "index.txt"), "");
  openssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", `${name}.key`, "-out", `${name}.csr`, "-subj", `/CN=${subject}`);
  const signer = selfSigned ? ["-selfsign", "-keyfile", `${name}.key`] : ["-cert", "ca.pem", "-keyfile", "ca.key"];
  openssl("ca", "-batch", "-notext", "-rand_serial", "-config", "ca.cnf", ...signer, "-in", `${name}.csr`, "-out", `${name}.pem`, "-extfile", `${name}.ext`, "-startdate", from, "-enddate", to);
  return { key: readFileSync(join(dir, `${name}.key`)), cert: readFileSync(join(dir, `${name}.pem`)) };
}
const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));

test("workerd's own TLS check sorts good certificates from bad ones", async (t) => {
  const cases = {
    good: [issue("good", "localhost"), { reached: true, trusted: true }],
    expired: [issue("expired", "localhost", { from: "20200101000000Z", to: "20210101000000Z" }), { reached: true, trusted: false }],
    selfSigned: [issue("self", "localhost", { selfSigned: true }), { reached: true, trusted: false }],
    wrongHost: [issue("wrong", "other.test"), { reached: true, trusted: false }],
  };
  const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: await bundle("test/runtime/probe-worker.js"), compatibilityDate: "2026-12-01" }));
  cleanup.push(() => mf.dispose());
  for (const [name, [identity, expected]] of Object.entries(cases)) {
    await t.test(name, async () => {
      const server = tls.createServer(identity, (socket) => socket.on("error", () => {}));
      server.on("tlsClientError", () => {});
      const port = await listen(server);
      cleanup.push(() => server.close());
      const response = await mf.dispatchFetch(`https://miner.test/?host=localhost&port=${port}`);
      assert.deepEqual(await response.json(), expected);
    });
  }
  await t.test("nothing listening", async () => {
    const spare = net.createServer();
    const port = await listen(spare);
    await new Promise((resolve) => spare.close(resolve));
    const response = await mf.dispatchFetch(`https://miner.test/?host=localhost&port=${port}`);
    assert.deepEqual(await response.json(), { reached: false });
  });
});
