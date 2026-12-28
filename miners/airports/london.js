import { unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";

const HOST = "api.tfl.gov.uk";
const LINES = {
  bakerloo: "bakerloo", central: "central", circle: "circle", district: "district", "hammersmith and city": "hammersmith-city", jubilee: "jubilee", metropolitan: "metropolitan", northern: "northern", piccadilly: "piccadilly", victoria: "victoria", "waterloo and city": "waterloo-city",
  elizabeth: "elizabeth", dlr: "dlr", "docklands light railway": "dlr", liberty: "liberty", lioness: "lioness", mildmay: "mildmay", suffragette: "suffragette", weaver: "weaver", windrush: "windrush",
};
// Codes for good service, no issues, information only, and closed for the night.
const NORMAL = new Set([10, 18, 19, 20]);

export function findLines(text) {
  const plain = text.toLowerCase().replace(/&/g, "and").replace(/\s+/g, " ");
  if (!/\bline\b|\btube\b|\bunderground\b|\boverground\b|\bdlr\b|\bdocklands\b/.test(plain)) return [];
  const named = Object.entries(LINES).filter(([name]) => new RegExp(`\\b${name}\\b`).test(plain) && (/^d(?:lr|ocklands)/.test(name) || new RegExp(`\\b${name}(?: \\w+)? line\\b|\\b${name}\\b.*\\b(?:tube|underground|overground)\\b`).test(plain))).map(([, id]) => id);
  if (named.length > 0) return [...new Set(named)];
  return /\b(?:london )?(?:tube|underground)\b/.test(plain) ? ["tube"] : [];
}

export async function loadLondon() {
  const url = `https://${HOST}/Line/Mode/tube,elizabeth-line,dlr,overground/Status`;
  const { data } = await whenFree(() => fetchJson(url, { name: "Transport for London", hosts: [HOST], maxBytes: 300_000, cf: edgeCache(60) }));
  if (!Array.isArray(data) || data.length < 10) throw unavailable("Transport for London sent an unreadable answer. Try again shortly.");
  return data.map(({ id, name, modeName, lineStatuses }) => ({ id, name, tube: modeName === "tube", trouble: (lineStatuses ?? []).filter(({ statusSeverity }) => !NORMAL.has(statusSeverity)).map(({ statusSeverityDescription, reason }) => ({ kind: String(statusSeverityDescription), reason: String(reason ?? "").replace(/\s+/g, " ").trim().slice(0, 200) })) }));
}

export async function checkLondon(wanted, load, now) {
  const lines = (await load()).filter(({ id, tube }) => (wanted.includes("tube") ? tube : wanted.includes(id)));
  if (lines.length === 0) throw unavailable("Transport for London did not list that line. Try again shortly.");
  const hit = lines.filter(({ trouble }) => trouble.length > 0);
  const label = ({ name, id }) => (id === "dlr" ? "The DLR" : /line$/i.test(name) ? `The ${name}` : `The ${name} line`);
  const at = new Date(now).toISOString();
  const said = hit.slice(0, 4).map((line) => `${label(line)} has ${line.trouble[0].kind.toLowerCase()}`).join(". ");
  return {
    route_or_flight: lines.length > 3 ? "London Underground" : lines.map(({ name }) => name).join(", "), disrupted: hit.length > 0, status: hit[0]?.trouble[0].kind.toLowerCase() ?? "good service", delay_minutes: hit.length > 0 ? null : 0, reason: hit[0]?.trouble[0].reason || null,
    events: hit.map((line) => ({ line: line.name, kind: line.trouble[0].kind, reason: line.trouble[0].reason })), as_of: at, source: "Transport for London",
    answer: `${hit.length > 0 ? `Yes. ${said}` : `No. ${lines.length > 3 ? "No Underground line reports a problem" : `${lines.map(label).join(" and ")} reports no problem`}`}, from Transport for London at ${at.slice(0, 16).replace("T", " ")} UTC.${hit[0]?.trouble[0].reason ? ` ${hit[0].trouble[0].reason}` : ""}`,
  };
}
