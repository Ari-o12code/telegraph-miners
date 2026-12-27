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

const TREASURY_2020 = {
  daily_treasury_yield_curve: 'Date,"1 Mo","2 Mo","3 Mo","6 Mo","1 Yr","2 Yr","3 Yr","5 Yr","7 Yr","10 Yr","20 Yr","30 Yr"\n03/06/2020,0.79,0.68,0.45,0.41,0.39,0.49,0.53,0.58,0.69,0.74,1.09,1.25\n03/05/2020,0.92,0.83,0.62,0.53,0.48,0.59,0.61,0.67,0.80,0.92,1.34,1.56\n',
  daily_treasury_real_yield_curve: 'Date,"5 YR","7 YR","10 YR","20 YR","30 YR"\n03/05/2020,-0.70,-0.60,-0.48,-0.16,0.05\n',
};
const WEEKLY = {
  "03/04/2020": "2020-03-04,1.45,4.68,2.18", "02/26/2020": "2020-02-26,1.58,4.75,2.25", "12/16/2026": "2026-12-16,4.14,7.25,4.25",
};
const debtRow = (date, name, rate) => ({ record_date: date, security_desc: name, avg_interest_rate_amt: rate });
const DEBT = [debtRow("2025-06-30", "Treasury Bills", "4.306"), debtRow("2025-06-30", "Treasury Notes", "3.048"), debtRow("2025-05-31", "Treasury Bills", "4.309")];

export const RATES_PAST = {
  "home.treasury.gov": (url) => new Response(url.pathname.includes("/2020/") ? TREASURY_2020[url.searchParams.get("type")] : "Date\n"),
  "www.freddiemac.com": () => new Response("date,pmms30,pmms30p,pmms15,pmms15p\n12/31/2020,2.67,0.7,2.17,0.6\n1/7/2021,2.65,0.7,2.16,0.6\n1/14/2021,2.79,0.7,2.23,0.7\n"),
  "markets.newyorkfed.org": (url) => new Response(JSON.stringify({ refRates: url.searchParams.get("endDate").startsWith("2025-03") ? [
    { effectiveDate: "2025-03-03", type: "SOFR", percentRate: 4.39 },
    { effectiveDate: "2025-03-04", type: "SOFR", percentRate: 4.33 },
    { effectiveDate: "2025-03-04", type: "EFFR", percentRate: 4.33, targetRateFrom: 4.25, targetRateTo: 4.5 },
  ] : [] })),
  "www.federalreserve.gov": (url) => new Response(url.pathname.startsWith("/datadownload/")
    ? `"Series Description","Federal funds","Prime","Primary credit"\n"Time Period","RIFSPFF_N.WW","RIFSPBLP_N.WW","RIFSRP_F02_N.WW"\n${WEEKLY[url.searchParams.get("to")] ?? ""}\n` : H15),
  "api.fiscaldata.treasury.gov": (url) => {
    const [, from, to] = url.searchParams.get("filter").match(/gte:([\d-]+),record_date:lte:([\d-]+)/);
    return new Response(JSON.stringify({ data: DEBT.filter((row) => row.record_date >= from && row.record_date <= to) }));
  },
};
