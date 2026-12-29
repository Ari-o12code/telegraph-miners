import { edgeCache, fetchJson } from "../../lib/upstream.js";
import { lookUp } from "../cve/cvss.js";

const EPSS = "api.first.org";
const CISA = "www.cisa.gov";
const day = (date) => (/^\d{4}-\d{2}-\d{2}$/.test(date ?? "") ? date : null);
const clean = (text, max) => String(text ?? "").replace(/[\u0000-\u001f<>]+/g, " ").replace(/\s*[\u2013-\u2015]\s*/g, ", ").replace(/\s+/g, " ").trim().slice(0, max);

async function readOdds(id) {
  const { data } = await fetchJson(`https://${EPSS}/data/v1/epss?cve=${id}`, { hosts: [EPSS], name: "FIRST", timeoutMs: 6000, cf: edgeCache(3600) });
  const one = data?.data?.find(({ cve }) => cve === id);
  const odds = Number(one?.epss);
  return one && odds >= 0 && odds <= 1 ? { odds, rank: Number(one.percentile) } : null;
}

async function readExploited(id) {
  const { data } = await fetchJson(`https://${CISA}/sites/default/files/feeds/known_exploited_vulnerabilities.json`, { hosts: [CISA], name: "CISA", timeoutMs: 9000, maxBytes: 6_000_000, cf: edgeCache(3600) });
  if (!Array.isArray(data?.vulnerabilities) || data.vulnerabilities.length < 500) throw new Error("short list");
  const one = data.vulnerabilities.find(({ cveID }) => cveID === id);
  return one ? { listed: true, added: day(one.dateAdded), due: day(one.dueDate), product: clean(`${one.vendorProject} ${one.product}`, 80), ransomware: /^known/i.test(one.knownRansomwareCampaignUse ?? "") } : { listed: false };
}

// What to do first: known attacks, then the odds of one, then the score.
export function priority({ score, exploited, odds }) {
  if (exploited) return ["critical", "patch now"];
  if (score === null || score === undefined) return odds >= 0.1 ? ["high", "patch within a week"] : ["unknown", "watch it until it is scored"];
  if (score >= 9 && odds >= 0.1) return ["critical", "patch now"];
  if (score >= 9 || (score >= 7 && odds >= 0.1)) return ["high", "patch within a week"];
  if (score >= 7 || odds >= 0.1) return ["medium", "patch within a month"];
  return ["low", "patch in the normal cycle"];
}

const percent = (odds) => (odds >= 0.995 ? "over 99%" : odds < 0.001 ? "under 0.1%" : `${(odds * 100).toFixed(odds < 0.1 ? 1 : 0)}%`);

export async function triage(id, apiKey) {
  const [scored, chance, known] = await Promise.all([lookUp(id, apiKey), readOdds(id).catch(() => null), readExploited(id).catch(() => null)]);
  const score = scored.cvss_score;
  const [level, action] = scored.status === "rejected" ? ["none", "no action, since the record was rejected"] : priority({ score, exploited: known?.listed, odds: chance?.odds ?? 0 });
  const lines = [
    score === null ? scored.answer : `${score.toFixed(1)} is the CVSS v${scored.cvss_version} base score of ${id} (${scored.severity.toLowerCase()}), scored by ${scored.scored_by}.`,
    `Triage: ${level} priority, ${action}.`,
    known?.listed ? `It is on CISA's list of vulnerabilities used in real attacks${known.added ? `, added ${known.added}` : ""}${known.ransomware ? ", and ransomware groups have used it" : ""}.` : known ? "It is not on CISA's list of vulnerabilities used in real attacks." : "",
    chance ? `FIRST puts the chance of an attack in the next 30 days at ${percent(chance.odds)}.` : "",
  ];
  return {
    cve_id: id, cvss_base_score: score, severity: scored.severity ?? null, vector: scored.vector ?? null, priority: level, action, known_exploited: known?.listed ?? null, exploited_since: known?.added ?? null, epss: chance?.odds ?? null, epss_percentile: chance?.rank ?? null, status: scored.status, source: scored.source,
    answer: lines.filter(Boolean).join(" "),
  };
}
