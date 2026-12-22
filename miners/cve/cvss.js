import { badInput, notFound } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";

const NVD_HOST = "services.nvd.nist.gov";
const CVE_HOST = "cveawg.mitre.org";

export function parseCveId(text) {
  const found = new Set((text.match(/\bCVE-\d{4}-\d{4,19}\b/gi) ?? []).map((id) => id.toUpperCase()));
  if (found.size === 0) throw badInput("Give a CVE id like CVE-2021-44228.");
  if (found.size > 1) throw badInput("Give one CVE id at a time.");
  return [...found][0];
}

const isScore = (value) => typeof value === "number" && value >= 0 && value <= 10;

export function severityOf(score) {
  if (score === 0) return "NONE";
  if (score < 4) return "LOW";
  if (score < 7) return "MEDIUM";
  if (score < 9) return "HIGH";
  return "CRITICAL";
}

// NVD's own v3.1 score first, then its v3.0, then a score another party gave NVD.
export function pickNvdScore(metrics = {}) {
  for (const type of ["Primary", "Secondary"]) {
    for (const key of ["cvssMetricV31", "cvssMetricV30"]) {
      const entry = (metrics[key] ?? []).find((m) => m.type === type && isScore(m.cvssData?.baseScore));
      if (entry) {
        return {
          score: entry.cvssData.baseScore,
          version: entry.cvssData.version,
          vector: entry.cvssData.vectorString,
          scored_by: entry.source === "nvd@nist.gov" ? "NVD" : "another party, as listed by NVD",
        };
      }
    }
  }
  return null;
}

export function pickProgramScore(record) {
  const { cna, adp = [] } = record.containers ?? {};
  for (const container of [cna, ...adp]) {
    for (const metric of container?.metrics ?? []) {
      const data = metric.cvssV3_1 ?? metric.cvssV3_0;
      if (isScore(data?.baseScore)) {
        return {
          score: data.baseScore,
          version: data.version,
          vector: data.vectorString,
          scored_by: container.providerMetadata?.shortName ?? "the CVE record's publisher",
        };
      }
    }
  }
  return null;
}

async function fromNvd(id, apiKey) {
  const { data } = await fetchJson(`https://${NVD_HOST}/rest/json/cves/2.0?cveId=${id}`, {
    name: "NVD",
    hosts: [NVD_HOST],
    headers: apiKey ? { apiKey } : {},
    timeoutMs: 12_000,
  });
  const cve = data?.vulnerabilities?.[0]?.cve;
  if (!cve || cve.id !== id) return { known: false };
  return { known: true, rejected: cve.vulnStatus === "Rejected", picked: pickNvdScore(cve.metrics), source: "NVD" };
}

async function fromProgram(id) {
  const { status, data } = await fetchJson(`https://${CVE_HOST}/api/cve/${id}`, { name: "The CVE Program", hosts: [CVE_HOST] });
  if (status === 404 || data?.cveMetadata?.cveId !== id) return { known: false };
  return {
    known: true,
    rejected: data.cveMetadata.state === "REJECTED",
    picked: pickProgramScore(data),
    source: "CVE Program",
  };
}

export async function lookUp(id, apiKey) {
  let result;
  let nvdDown = false;
  try {
    result = await fromNvd(id, apiKey);
  } catch {
    nvdDown = true;
  }
  if (!result?.picked && !result?.rejected) {
    try {
      const other = await fromProgram(id);
      if (other.known) result = other;
    } catch (error) {
      if (nvdDown) throw error;
    }
  }
  if (!result?.known) {
    if (nvdDown) throw notFound(`The CVE Program has no record of ${id}, and NVD did not answer.`);
    throw notFound(`Neither NVD nor the CVE Program has a record of ${id}.`);
  }
  return describe(id, result);
}

function describe(id, { rejected, picked, source }) {
  if (rejected) {
    return { cve_id: id, cvss_score: null, status: "rejected", source, answer: `${id} was rejected, so it has no CVSS v3 score.` };
  }
  if (!picked) {
    return { cve_id: id, cvss_score: null, status: "not_scored", source, answer: `${id} has no published CVSS v3 base score yet.` };
  }
  const severity = severityOf(picked.score);
  return {
    cve_id: id,
    cvss_score: picked.score,
    severity,
    cvss_version: picked.version,
    vector: picked.vector,
    scored_by: picked.scored_by,
    status: "scored",
    source,
    answer: `${picked.score.toFixed(1)}. ${id} has a CVSS v${picked.version} base score of ${picked.score.toFixed(1)} (${severity.toLowerCase()}), scored by ${picked.scored_by}.`,
  };
}
