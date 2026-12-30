import { fetchJson } from "../../lib/upstream.js";

// How long a vendor's own status page says it was down in a stretch of time.
// Statuspage counts a major outage in full and a partial one at 30%, and so does this.
const WEIGHT = { major_outage: 1, partial_outage: 0.3 };
const IMPACT = { critical: 1, major: 0.3 };
const tidy = (value) => String(value ?? "").replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f<>]+/g, " ").replace(/\s+/g, " ").trim();
const headline = (value) => { const text = tidy(value).split(/(?<=[a-z]{3})\.\s/)[0]; return text.length <= 100 ? text : `${text.slice(0, 100).replace(/\s+\S*$/, "")}...`; };

// Weighted seconds covered by [start, end, weight] stretches, taking the heaviest where they overlap.
export function covered(stretches, from, to) {
  const cut = stretches.map(([start, end, weight]) => [Math.max(start, from), Math.min(end, to), weight]).filter(([start, end]) => end > start);
  const edges = [...new Set(cut.flat().filter((_, i) => i % 3 !== 2))].sort((a, b) => a - b);
  let sum = 0;
  for (let i = 0; i + 1 < edges.length; i += 1) sum += (edges[i + 1] - edges[i]) * Math.max(0, ...cut.filter(([start, end]) => start <= edges[i] && end >= edges[i + 1]).map(([, , weight]) => weight));
  return sum / 1000;
}

// Each part's outages, from the changes of state that every update records.
export function outages(incidents, now) {
  const parts = {};
  const events = [];
  for (const incident of incidents) {
    const start = Date.parse(incident.started_at ?? incident.created_at);
    const end = incident.resolved_at ? Date.parse(incident.resolved_at) : now;
    const updates = [...(incident.incident_updates ?? [])].map((one) => ({ at: Date.parse(one.display_at ?? one.created_at), changes: one.affected_components ?? [] })).sort((a, b) => a.at - b.at);
    const state = {};
    let recorded = false;
    for (const { at, changes } of updates) {
      for (const { name, new_status: next } of changes) {
        if (!name || !next) continue;
        recorded = true;
        const had = state[name];
        if (had && had.next !== next) (parts[name] ??= []).push([had.at, at, WEIGHT[had.next] ?? 0]);
        if (!had || had.next !== next) state[name] = { at, next };
      }
    }
    for (const [name, { at, next }] of Object.entries(state)) if (WEIGHT[next]) (parts[name] ??= []).push([at, end, WEIGHT[next]]);
    const weight = IMPACT[incident.impact] ?? 0;
    // A page that names no parts still gives each incident an impact.
    if (!recorded && weight) (parts["the service"] ??= []).push([start, end, weight]);
    events.push({ title: headline(incident.name), impact: incident.impact ?? "none", start, end, parts: Object.keys(state) });
  }
  return { parts, events };
}

export async function fromStatuspage(page, now) {
  const { data } = await fetchJson(`https://${page}/api/v2/incidents.json`, { hosts: [page], name: "status page", timeoutMs: 9000, maxBytes: 5_000_000 });
  const incidents = data.incidents ?? [];
  const oldest = Math.min(now, ...incidents.map((one) => Date.parse(one.started_at ?? one.created_at)));
  return { ...outages(incidents, now), oldest: incidents.length >= 25 ? oldest : 0, page };
}

// Statuspage's own archive, three months to a page, for the time before its recent list.
const PAGES_AT_ONCE = 5;
const DETAILS = 16;
export async function fromArchive(page, from, to, now) {
  const months = (at) => { const [a, b] = [new Date(now), new Date(at)]; return (a.getUTCFullYear() - b.getUTCFullYear()) * 12 + a.getUTCMonth() - b.getUTCMonth(); };
  const [first, last] = [Math.floor(months(to) / 3) + 1, Math.floor(months(from) / 3) + 1];
  if (last - first >= PAGES_AT_ONCE || last > 60) return null;
  const hosts = [page];
  const lists = await Promise.all(Array.from({ length: last - first + 1 }, (_, i) => fetchJson(`https://${page}/history.json?page=${first + i}`, { hosts, name: "status page", timeoutMs: 32_000, maxBytes: 5_000_000 })));
  const rows = lists.flatMap(({ data }) => (data.months ?? []).flatMap(({ name, year, incidents }) => (incidents ?? []).map((one) => ({ ...one, at: Date.parse(`${name} 1, ${year} UTC`) }))));
  if (!lists.some(({ data }) => Array.isArray(data.months))) return null;
  const near = rows.filter(({ at, code }) => at <= to && at + 32 * 86_400_000 >= from && /^[a-z0-9]{6,20}$/.test(code ?? ""));
  const serious = near.filter(({ impact }) => ["critical", "major"].includes(impact)).sort((a, b) => (a.impact === b.impact ? 0 : a.impact === "critical" ? -1 : 1));
  const read = await Promise.all(serious.slice(0, DETAILS).map(({ code }) => fetchJson(`https://${page}/incidents/${code}.json`, { hosts, name: "status page", timeoutMs: 14_000, maxBytes: 1_000_000 }).then(({ data }) => data).catch(() => null)));
  const { parts, events } = outages(read.filter(Boolean), now);
  const lesser = near.filter(({ impact }) => ["minor", "none", "maintenance"].includes(impact)).map(({ name, impact, at, timestamp }) => { const day = Number(String(timestamp).match(/data-var='date'>(\d+)/)?.[1] ?? 1); return { title: headline(name), impact, start: at + (day - 1) * 86_400_000, end: at + (day - 1) * 86_400_000, parts: [] }; });
  return { parts, events: [...events, ...lesser], oldest: 0, page, partly: serious.length > DETAILS || read.some((one) => one === null) };
}

// Google lists an incident once for all the products and places it touched.
const GOOGLE = { GCP: ["status.cloud.google.com", "https://status.cloud.google.com/incidents.json"], "Google Workspace": ["www.google.com/appsstatus", "https://www.google.com/appsstatus/dashboard/incidents.json"] };
const GOOGLE_WEIGHT = { SERVICE_OUTAGE: 1, SERVICE_DISRUPTION: 0.3 };
export async function fromGoogle(name, now) {
  const [page, url] = GOOGLE[name];
  const { data } = await fetchJson(url, { hosts: [new URL(url).hostname], name: "Google status", timeoutMs: 9000, maxBytes: 5_000_000 });
  const parts = {};
  const events = data.map((one) => {
    const [start, end] = [Date.parse(one.begin), one.end ? Date.parse(one.end) : now];
    const weight = GOOGLE_WEIGHT[one.status_impact] ?? 0;
    if (weight) for (const { title } of one.affected_products ?? []) (parts[title] ??= []).push([start, end, weight]);
    return { title: headline(one.external_desc.replace(/\*\*/g, "").replace(/^(?:Title|Summary)\s*:?\s*/i, "")), impact: weight === 1 ? "critical" : weight ? "major" : "none", start, end, parts: (one.affected_products ?? []).map(({ title }) => title) };
  });
  return { parts, events, oldest: Math.min(now, ...events.map(({ start }) => start)), page };
}

// Amazon's history gives each event a start and a log. Red and yellow events touched customers.
export async function fromAmazon(now) {
  const host = "history-events-us-west-2-prod.s3.amazonaws.com";
  const { data } = await fetchJson(`https://${host}/historyevents.json`, { hosts: [host], name: "AWS health", timeoutMs: 9000, maxBytes: 5_000_000 });
  const parts = {};
  const events = Object.entries(data).flatMap(([key, list]) => list.map((one) => {
    const log = one.event_log ?? [];
    const start = Number(one.date) * 1000;
    const end = Math.max(start, ...log.map(({ timestamp }) => Number(timestamp) * 1000));
    const worst = Math.max(0, ...log.map(({ status }) => Number(status)));
    const region = key.match(/([a-z]{2}(?:-gov)?-[a-z]+-\d)$/)?.[1] ?? null;
    const service = one.arn?.split("/")[1]?.replaceAll("_", " ") ?? key;
    const weight = worst >= 3 ? 1 : worst === 2 ? 0.3 : 0;
    const part = `${service}${region ? ` in ${region}` : ""}`;
    if (weight) (parts[part] ??= []).push([start, end, weight]);
    return { title: headline(one.summary.replace(/^\[\w+\]\s*/, "")), impact: worst >= 3 ? "critical" : worst === 2 ? "major" : "minor", start, end, parts: [part] };
  }));
  return { parts, events, oldest: Math.min(now, ...events.map(({ start }) => start)), page: "health.aws.amazon.com" };
}

// Slack keeps its own list, where an outage is a full stop and an incident touches some users.
export async function fromSlack(now) {
  const host = "slack-status.com";
  const { data } = await fetchJson(`https://${host}/api/v2.0.0/history`, { hosts: [host], name: "Slack status", timeoutMs: 9000, maxBytes: 5_000_000 });
  const parts = {};
  const events = data.filter(({ type }) => type !== "notice").map((one) => {
    const [start, end] = [Date.parse(one.date_created), one.status === "active" ? now : Date.parse(one.date_updated)];
    const weight = one.type === "outage" ? 1 : 0;
    if (weight) (parts.Slack ??= []).push([start, end, weight]);
    return { title: headline(one.title), impact: weight ? "critical" : "minor", start, end, parts: ["Slack"] };
  });
  return { parts, events, oldest: Math.min(now, ...data.map((one) => Date.parse(one.date_created))), page: host };
}
