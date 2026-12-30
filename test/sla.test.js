import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { checkSla } from "../miners/sla/check.js";
import { covered, outages } from "../miners/sla/history.js";
import { creditFor, stepsIn } from "../miners/sla/sums.js";
import { json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const NOW = Date.parse("2026-12-30T10:00:00Z");
const HOUR = 3_600_000;

test("sla: counts overlapping outages once, at the heavier weight", () => {
  assert.equal(covered([[0, 2 * HOUR, 0.3], [HOUR, 3 * HOUR, 1]], 0, 10 * HOUR), 0.3 * 3600 + 7200);
  assert.equal(covered([[0, 4 * HOUR, 1]], HOUR, 2 * HOUR), 3600);
  assert.equal(covered([], 0, HOUR), 0);
});

const change = (at, name, old, next) => ({ status: "x", display_at: at, affected_components: [{ name, old_status: old, new_status: next }] });
const incidents = [
  { name: "Actions is down", impact: "critical", started_at: "2026-11-10T10:00:00Z", resolved_at: "2026-11-10T13:00:00Z", incident_updates: [change("2026-11-10T12:00:00Z", "Actions", "major_outage", "operational"), change("2026-11-10T10:00:00Z", "Actions", "operational", "major_outage")] },
  { name: "Slow pages", impact: "minor", started_at: "2026-11-20T10:00:00Z", resolved_at: "2026-11-20T11:00:00Z", incident_updates: [change("2026-11-20T10:00:00Z", "Pages", "operational", "degraded_performance")] },
];

test("sla: reads each part's outages from the changes of state", () => {
  const { parts, events } = outages(incidents, NOW);
  assert.deepEqual(parts.Actions.filter(([, , weight]) => weight), [[Date.parse("2026-11-10T10:00:00Z"), Date.parse("2026-11-10T12:00:00Z"), 1]]);
  assert.equal(events.length, 2);
});

test("sla: judges a vendor by its status page over the last whole month", async () => {
  mockFetch({ "www.githubstatus.com": () => json({ incidents }) });
  const missed = await checkSla({ service: "GitHub Actions", question: "Did GitHub Actions meet its SLA last month?" }, NOW);
  assert.deepEqual([missed.compliant, missed.uptime_pct, missed.sla_target_pct, missed.period], [false, 99.7222, 99.9, "1 Nov 2026 to 30 Nov 2026"]);
  assert.match(missed.answer, /^No, GitHub Actions missed its 99\.9% SLA.*2 hours|120 minutes.*5% credit/);
  const met = await checkSla({ service: "GitHub", period: "December 2026" }, NOW);
  assert.deepEqual([met.compliant, met.uptime_pct], [true, 100]);
  assert.match(met.answer, /^GitHub met its 99\.9% SLA from 1 Dec 2026 to 30 Dec 2026/);
});

test("sla: works out figures given in the question", async () => {
  mockFetch({});
  const ask = (question, service = "host") => checkSla({ service, question }, NOW);
  assert.match((await ask("Our host promised 99.95% uptime in November and was down 38 minutes. Was the SLA breached?")).answer, /^Yes, the SLA was breached\. Uptime was 99\.912%/);
  assert.match((await ask("Three outages of 12, 9 and 25 minutes hit us in a 30-day month. The target is 99.9%. Compliant?")).answer, /^No, .*46 minutes down/);
  assert.match((await ask("The SLA requires p95 latency under 200 ms. Last month it was 240 ms. Met or breached?")).answer, /^The SLA was breached: it measured 240 ms/);
  assert.equal((await ask("Uptime was 99.95% and SLA 99.9%. Is the provider in breach?")).compliant, true);
  assert.match((await ask("Our vendor guarantees 99.9% a quarter. We logged outages of 1 hour 10 minutes and 55 minutes in Q3. Did they keep it?")).answer, /^Yes, the SLA was met.*leaves/);
  assert.match((await ask("Uptime was 99.2% in December against a 99.5% SLO. By how many minutes did it miss?")).answer, /^The SLA was breached.*went over by 2\.2 hours/);
  const steps = stepsIn("10% credit below 99.9%, 25% credit below 99%");
  assert.deepEqual([creditFor(98, steps), creditFor(99.5, steps), creditFor(99.95, steps)], [25, 10, 0]);
});

test("sla: says so when nothing is published and answers general questions", async () => {
  mockFetch({});
  const none = await checkSla({ service: "Acme Hosting", period: "Q3 2026" }, NOW);
  assert.equal(none.compliant, null);
  assert.match(none.answer, /^I can't judge Acme Hosting/);
  assert.match((await checkSla({ service: "What is an error budget?" }, NOW)).answer, /0\.1%/);
});
