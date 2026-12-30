import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { lookUp, parseCveId, severityOf } from "../miners/cve/cvss.js";
import service from "../miners/cve/index.js";
import { NVD_NONE, nvd, nvdScore, program } from "./fixtures/upstreams.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const NVD = "services.nvd.nist.gov";
const CVE = "cveawg.mitre.org";

test("reads one CVE id out of the text", () => {
  assert.equal(parseCveId(" cve-2021-44228 "), "CVE-2021-44228");
  assert.equal(parseCveId("What is the CVSS v3 base score of CVE-2017-0144?"), "CVE-2017-0144");
  for (const bad of ["", "CVE-21-1", "log4shell", "CVE-2021-44228&apiKey=x CVE-2020-0601"]) assert.throws(() => parseCveId(bad), { status: 400 });
});

test("severity bands follow CVSS v3", () => {
  assert.deepEqual([0, 0.1, 3.9, 4, 6.9, 7, 8.9, 9, 10].map(severityOf),
    ["NONE", "LOW", "LOW", "MEDIUM", "MEDIUM", "HIGH", "HIGH", "CRITICAL", "CRITICAL"]);
});

test("NVD's own score wins over another party's, and v2 is never used", async () => {
  mockFetch({ [NVD]: () => json(nvd("CVE-2014-0160", { cvssMetricV31: [nvdScore(9.1, "Secondary", "other"), nvdScore(7.5)], cvssMetricV2: [nvdScore(5)] })) });
  const result = await lookUp("CVE-2014-0160");
  assert.equal(result.cvss_score, 7.5);
  assert.equal(result.scored_by, "NVD");
  assert.match(result.answer, /^7\.5\. /);
});

test("an NVD v3.0 score beats another party's v3.1", async () => {
  mockFetch({ [NVD]: () => json(nvd("CVE-2017-0144", { cvssMetricV31: [nvdScore(8.8, "Secondary", "other")], cvssMetricV30: [nvdScore(8.1, "Primary", "nvd@nist.gov", "3.0")] })) });
  assert.equal((await lookUp("CVE-2017-0144")).cvss_score, 8.1);
});

test("falls back to the CVE Program when NVD is down or has no v3 score", async () => {
  const other = () => json(program("CVE-2021-44228", { cna: [{ other: { type: "unknown" } }], adp: [{ cvssV3_1: { version: "3.1", baseScore: 10, vectorString: "CVSS:3.1/AV:N" } }] }));
  mockFetch({ [NVD]: () => new Response("", { status: 503 }), [CVE]: other });
  let result = await lookUp("CVE-2021-44228");
  assert.equal(result.cvss_score, 10);
  assert.equal(result.scored_by, "CISA-ADP");
  mock.restoreAll();
  mockFetch({ [NVD]: () => json(nvd("CVE-2021-44228", { cvssMetricV2: [nvdScore(9.3)] })), [CVE]: other });
  result = await lookUp("CVE-2021-44228");
  assert.equal(result.cvss_score, 10);
});

test("says so when a CVE is unscored, rejected or unknown", async () => {
  const id = "CVE-2026-99999";
  mockFetch({ [NVD]: () => json(nvd(id, { cvssMetricV40: [nvdScore(9)] })), [CVE]: () => json(program(id)) });
  const unscored = await lookUp(id);
  assert.equal(unscored.cvss_score, null);
  assert.match(unscored.answer, /no published CVSS v3/);
  mock.restoreAll();
  mockFetch({ [NVD]: () => json(nvd(id, {}, "Rejected")) });
  assert.equal((await lookUp(id)).status, "rejected");
  mock.restoreAll();
  mockFetch({ [NVD]: () => json(NVD_NONE), [CVE]: () => new Response("", { status: 404 }) });
  await assert.rejects(lookUp(id), { status: 404 });
  mock.restoreAll();
  mockFetch({});
  await assert.rejects(lookUp(id), { status: 503 });
});

test("an answer about a different CVE is not passed off as this one", async () => {
  mockFetch({ [NVD]: () => json(nvd("CVE-2000-0001", { cvssMetricV31: [nvdScore(9)] })), [CVE]: () => json(program("CVE-2000-0001")) });
  await assert.rejects(lookUp("CVE-2024-3094"), { status: 404 });
});

test("the endpoint answers and sends the key only to NVD", async () => {
  const seen = [];
  mock.method(globalThis, "fetch", async (url, { headers }) => {
    seen.push([new URL(url).hostname, headers.apiKey]);
    return new URL(url).hostname === NVD ? json(NVD_NONE) : json(program("CVE-2024-3094", { cna: [{ cvssV3_1: { version: "3.1", baseScore: 10 } }] }));
  });
  const env = { CALLER_LIMIT: { limit: async () => ({ success: true }) }, TOTAL_LIMIT: { limit: async () => ({ success: true }) }, NVD_API_KEY: "test-key" };
  const { status, body } = await call(service, get("/v1/cvss?cve_id=CVE-2024-3094"), env);
  assert.equal(status, 200);
  assert.equal(body.cvss_score, 10);
  assert.deepEqual(seen, [[NVD, "test-key"], [CVE, undefined]]);
  assert.doesNotMatch(JSON.stringify(body), /test-key/);
});

test("says what the flaw is, when it was published and whether it is exploited", async () => {
  const found = nvd("CVE-2014-0160", { cvssMetricV31: [nvdScore(7.5)] });
  const long = `The heartbeat code reads past its buffer. ${"More detail follows here. ".repeat(40)}`;
  Object.assign(found.vulnerabilities[0].cve, { published: "2014-04-07T22:55:03.893", cisaExploitAdd: "2022-05-04", descriptions: [{ lang: "es", value: "No" }, { lang: "en", value: long }] });
  mockFetch({ [NVD]: () => json(found) });
  const result = await lookUp("CVE-2014-0160");
  assert.deepEqual([result.published, result.known_exploited, result.description.length <= 360], ["2014-04-07", "2022-05-04", true]);
  assert.match(result.answer, /^7\.5\. .* published on 2014-04-07\. CISA has listed it as exploited in attacks since 2022-05-04\. The heartbeat code reads past its buffer\./);
});
