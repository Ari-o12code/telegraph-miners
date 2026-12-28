import { unavailable } from "../../lib/errors.js";
import { fetchJson, fetchText } from "../../lib/upstream.js";
import { isoDate } from "./when.js";

const FED = "www.federalreserve.gov";
const NYFED = "markets.newyorkfed.org";
const FREDDIE = "www.freddiemac.com";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const isRate = (value) => Number.isFinite(value) && value > -5 && value < 100;

const textOf = (html) =>
  html
    .replace(/<sup[\s\S]*?<\/sup>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

const labelOf = (cell) => cell.toLowerCase().replace(/[\d\s,]+$/, "").trim();

// Read the H.15 table by its row labels and section headings.
export function parseH15(html) {
  let dates = [];
  let section = "";
  const series = {};
  const keep = (name, cells) => {
    if (series[name]) return;
    const days = {};
    let newest;
    dates.forEach((date, i) => {
      const raw = cells[cells.length - dates.length + i];
      const value = /^-?\d+(\.\d+)?$/.test(raw ?? "") ? Number(raw) : NaN;
      if (!isRate(value)) return;
      days[date] = value;
      newest = { value, date };
    });
    if (newest) series[name] = { ...newest, days };
  };
  for (const [, row] of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((match) => textOf(match[1]));
    if (cells.length === 0) continue;
    if (/^instruments?/i.test(cells[0])) {
      dates = cells.slice(1).map((cell) => cell.match(/(\d{4})\s+([a-z]{3})[a-z]*\s+(\d{1,2})/i)).filter(Boolean)
        .map(([, year, month, day]) => isoDate(year, MONTHS.indexOf(month.toLowerCase()) + 1, day));
      continue;
    }
    if (dates.length === 0) continue;
    const label = labelOf(cells[0]);
    const values = cells.slice(1).filter(Boolean);
    if (!values.some((value) => /^(?:-?\d|n\.?[ad])/i.test(value))) {
      section = label;
      continue;
    }
    if (label === "bank prime loan") keep("prime", cells);
    if (label === "discount window primary credit") keep("discount", cells);
    if (section === "nominal" && /^\d+-(month|year)$/.test(label)) keep(`cmt_${label}`, cells);
    if (section === "inflation indexed" && /^\d+-year$/.test(label)) keep(`tips_${label}`, cells);
  }
  if (!series.prime || !series["cmt_10-year"]) throw unavailable("The Federal Reserve page has changed, so I can't read it safely.");
  return series;
}

export function parsePmms(csv) {
  const lines = csv.trim().split(/\r?\n/);
  const columns = lines[0].toLowerCase().split(",").map((cell) => cell.replace(/"/g, "").trim());
  const at = { date: columns.indexOf("date"), pmms30: columns.indexOf("pmms30"), pmms15: columns.indexOf("pmms15") };
  if (Object.values(at).includes(-1)) throw unavailable("Freddie Mac's file has changed, so I can't read it safely.");
  const series = {};
  for (const line of lines.slice(-8)) {
    const cells = line.split(",").map((cell) => cell.replace(/"/g, "").trim());
    const day = cells[at.date]?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!day) continue;
    const date = isoDate(day[3], day[1], day[2]);
    for (const name of ["pmms30", "pmms15"]) {
      const value = cells[at[name]] ? Number(cells[at[name]]) : NaN;
      if (isRate(value) && (!series[name] || date > series[name].date)) series[name] = { value, date };
    }
  }
  if (!series.pmms30) throw unavailable("Freddie Mac's file has changed, so I can't read it safely.");
  return series;
}

export function parseNyFed(data, mustHave = true) {
  const series = {};
  const put = (name, value, date) => {
    if (isRate(value) && /^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) series[name] = { value, date };
  };
  for (const rate of data?.refRates ?? []) {
    if (["SOFR", "EFFR", "OBFR", "TGCR", "BGCR"].includes(rate.type)) put(rate.type.toLowerCase(), rate.percentRate, rate.effectiveDate);
    if (rate.type === "EFFR") {
      put("target_upper", rate.targetRateTo, rate.effectiveDate);
      put("target_lower", rate.targetRateFrom, rate.effectiveDate);
    }
    if (rate.type === "SOFRAI") {
      for (const days of [30, 90, 180]) put(`sofr_${days}d`, rate[`average${days}day`], rate.effectiveDate);
    }
  }
  if (mustHave && !series.sofr && !series.effr) throw unavailable("The New York Fed's answer has changed, so I can't read it safely.");
  return series;
}

export const SOURCES = {
  h15: {
    name: "Federal Reserve H.15",
    maxAgeDays: 10,
    load: async () => parseH15((await fetchText(`https://${FED}/releases/h15/`, { name: "The Federal Reserve", hosts: [FED] })).text),
  },
  pmms: {
    name: "Freddie Mac PMMS",
    maxAgeDays: 16,
    load: async () => parsePmms((await fetchText(`https://${FREDDIE}/pmms/docs/PMMS_history.csv`, { name: "Freddie Mac", hosts: [FREDDIE] })).text),
  },
  nyfed: {
    name: "Federal Reserve Bank of New York",
    maxAgeDays: 10,
    load: async () => parseNyFed((await fetchJson(`https://${NYFED}/api/rates/all/latest.json`, { name: "The New York Fed", hosts: [NYFED] })).data),
  },
};
