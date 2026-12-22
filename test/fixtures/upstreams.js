import { readFileSync } from "node:fs";

const file = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
export const H15 = file("h15.html");
export const PMMS = file("pmms.csv");

export const NYFED = {
  refRates: [
    { effectiveDate: "2026-12-22", type: "SOFRAI", average30day: 4.03936, average90day: 3.9642, average180day: 3.83122, index: 1.27238985 },
    { effectiveDate: "2026-12-21", type: "EFFR", percentRate: 4.14, targetRateFrom: 4.0, targetRateTo: 4.25 },
    { effectiveDate: "2026-12-21", type: "OBFR", percentRate: 4.13 },
    { effectiveDate: "2026-12-21", type: "SOFR", percentRate: 4.17 },
    { effectiveDate: "2026-12-21", type: "TGCR", percentRate: 4.14 },
    { effectiveDate: "2026-12-21", type: "BGCR", percentRate: 4.14 },
  ],
};

const v3 = (score, type = "Primary", source = "nvd@nist.gov", version = "3.1") => ({
  source, type, cvssData: { version, vectorString: `CVSS:${version}/AV:N`, baseScore: score },
});
export const nvd = (id, metrics, vulnStatus = "Analyzed") => ({ totalResults: 1, vulnerabilities: [{ cve: { id, vulnStatus, metrics } }] });
export const NVD_NONE = { totalResults: 0, vulnerabilities: [] };
export const nvdScore = v3;
export const program = (id, { cna = [], adp = [], state = "PUBLISHED" } = {}) => ({
  cveMetadata: { cveId: id, state },
  containers: {
    cna: { providerMetadata: { shortName: "apache" }, metrics: cna },
    adp: [{ providerMetadata: { shortName: "CVE" } }, { providerMetadata: { shortName: "CISA-ADP" }, metrics: adp }],
  },
});
