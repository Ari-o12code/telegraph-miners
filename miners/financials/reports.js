import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";
import { METRICS } from "./metrics.js";

const HOST = "data.sec.gov";
const DAY = 86_400_000;
const pad = (cik) => String(cik).padStart(10, "0");
const span = ({ start, end }) => (start ? Math.round((Date.parse(end) - Date.parse(start)) / DAY) + 1 : 0);

// Every value a company filed under one tag. Empty when it never used the tag.
async function filed(cik, taxonomy, tag) {
  const { status, data } = await whenFree(() => fetchJson(`https://${HOST}/api/xbrl/companyconcept/CIK${pad(cik)}/${taxonomy}/${tag}.json`, { hosts: [HOST], name: "SEC EDGAR", timeoutMs: 12_000, maxBytes: 3_000_000, cf: edgeCache(3600) }), [600, 1500]);
  if (status === 404) return { unit: null, rows: [] };
  const [unit, rows] = Object.entries(data?.units ?? {}).sort(([a, x], [b, y]) => (b.startsWith("USD") ? 1 : 0) - (a.startsWith("USD") ? 1 : 0) || y.length - x.length)[0] ?? [null, []];
  return { unit, rows: rows.filter(({ end, val }) => /^\d{4}-\d\d-\d\d$/.test(end ?? "") && Number.isFinite(val)) };
}

// Sort one tag's rows into years, quarters and dated balances.
export function shelve(rows, kind) {
  const newest = new Map();
  for (const row of rows) if (/^(?:10-K|10-Q|20-F|40-F|10-KT|6-K)/.test(row.form ?? "") && (newest.get(row.accn)?.end ?? "") < row.end) newest.set(row.accn, row);
  const [years, quarters, dates] = [new Map(), new Map(), new Map()];
  const keep = (map, key, row) => { const held = map.get(key); if (!held || row.filed >= held.filed) map.set(key, row); };
  const label = new Map();
  for (const row of rows) {
    const own = newest.get(row.accn)?.end === row.end;
    if (own && row.fy && !label.has(row.end)) label.set(row.end, { fy: row.fy, fp: row.fp });
  }
  // A year is named by the report that covers it, and by its end date when none is held.
  const yearOf = (end) => { const said = label.get(end); return said?.fp === "FY" ? said.fy : Number(end.slice(0, 4)) - (Number(end.slice(5, 7)) === 1 && Number(end.slice(8)) < 15 ? 1 : 0); };
  for (const row of rows) {
    const days = span(row);
    if (kind === "point") { keep(dates, row.end, row); if (label.get(row.end)?.fp === "FY") keep(years, label.get(row.end).fy, row); }
    else if (days > 340 && days < 380 && /^(?:10-K|20-F|40-F)/.test(row.form ?? "")) keep(years, yearOf(row.end), row);
    else if (days > 75 && days < 105) keep(quarters, row.end, row);
  }
  const by = new Map([...years].map(([fy, row]) => [row.end, fy]));
  const list = [...quarters.values()].sort((a, b) => a.end.localeCompare(b.end)).map((row) => {
    const within = [...years].find(([, year]) => year.start && row.start >= year.start && row.end <= year.end);
    const said = label.get(row.end);
    const nth = within ? Math.round((Date.parse(row.end) - Date.parse(within[1].start)) / DAY / 91.3) : said && /^Q\d$/.test(said.fp) ? Number(said.fp[1]) : null;
    return { ...row, fy: within?.[0] ?? said?.fy ?? null, quarter: nth };
  });
  // The last quarter of a year is what the first three leave of it.
  if (kind === "flow" || kind === "share") for (const [fy, year] of years) {
    const three = list.filter((row) => row.fy === fy && row.quarter < 4);
    if (three.length === 3 && !list.some((row) => row.fy === fy && row.quarter === 4)) list.push({ start: new Date(Date.parse(three[2].end) + DAY).toISOString().slice(0, 10), end: year.end, val: year.val - three.reduce((sum, { val }) => sum + val, 0), filed: year.filed, fy, quarter: 4, worked: true });
  }
  list.sort((a, b) => a.end.localeCompare(b.end));
  return { years: new Map([...years].map(([fy, row]) => [Number(fy), { ...row, fy: Number(fy) }])), quarters: list, dates: [...dates.values()].sort((a, b) => a.end.localeCompare(b.end)), by };
}

const covers = (shelf, kind, { year, quarter }) => (year && quarter ? shelf.quarters.some((row) => row.fy === year && row.quarter === quarter) : year ? shelf.years.has(year) || (kind === "point" && shelf.dates.some(({ end }) => end.startsWith(String(year)))) : (kind === "point" ? shelf.dates.length > 0 : shelf.years.size > 0));
const latest = (shelf, kind) => (kind === "point" ? shelf.dates.at(-1)?.end : [...shelf.years.values()].map(({ end }) => end).sort().at(-1)) ?? "";

// One metric of one company, from the tag that covers the period asked for.
export async function metricOf(company, name, period = {}) {
  const { kind, tags, ifrs } = METRICS[name];
  const all = [...tags.map((tag) => ["us-gaap", tag]), ...(ifrs ?? []).map((tag) => ["ifrs-full", tag])];
  if (name === "shares") all.unshift(["dei", "EntityCommonStockSharesOutstanding"]);
  const found = [];
  const fresh = new Date(Date.now() - 550 * DAY).toISOString().slice(0, 10);
  for (let at = 0; at < all.length; at += 3) {
    const some = await Promise.all(all.slice(at, at + 3).map(async ([taxonomy, tag]) => { const { unit, rows } = await filed(company.cik, taxonomy, tag); return { tag, unit, shelf: shelve(rows, kind) }; }));
    found.push(...some.filter(({ shelf }) => shelf.years.size + shelf.dates.length + shelf.quarters.length));
    if (found.some(({ shelf }) => covers(shelf, kind, period) && (period.year || latest(shelf, kind) > fresh))) break;
  }
  const fit = found.filter(({ shelf }) => covers(shelf, kind, period));
  const best = period.year ? fit[0] : fit.sort((a, b) => (latest(b.shelf, kind) > latest(a.shelf, kind) ? 1 : -1))[0];
  if (!best || (!period.year && latest(best.shelf, kind) < fresh)) return null;
  return { ...best, kind, currency: /^[A-Z]{3}/.exec(best.unit ?? "")?.[0] ?? "USD" };
}

// The value for a year, a quarter, the last twelve months or the newest report.
export function read({ shelf, kind }, { year, quarter, recent, trailing } = {}) {
  if (year && quarter) { const row = shelf.quarters.find((one) => one.fy === year && one.quarter === quarter); return row ? { ...row, of: `the ${["first", "second", "third", "fourth"][quarter - 1]} quarter of fiscal ${year}` } : null; }
  if (year) { const row = shelf.years.get(year) ?? (kind === "point" ? shelf.dates.filter(({ end }) => end.startsWith(String(year))).at(-1) : null); return row ? { ...row, fy: year, of: kind === "point" ? `at the end of fiscal ${year}` : `fiscal ${year}` } : null; }
  if (kind === "point") { const row = shelf.dates.at(-1); return row ? { ...row, of: "at the last report" } : null; }
  if (recent) { const row = shelf.quarters.at(-1); if (row?.quarter && row.fy) return { ...row, of: `the ${["first", "second", "third", "fourth"][row.quarter - 1]} quarter of fiscal ${row.fy}` }; }
  if (trailing) {
    const four = shelf.quarters.slice(-4);
    const year = [...shelf.years.values()].sort((a, b) => a.end.localeCompare(b.end)).at(-1);
    if (four.length === 4 && Date.parse(four[3].end) - Date.parse(four[0].start) < 380 * DAY && four[3].end > (year?.end ?? "")) return { val: four.reduce((sum, { val }) => sum + val, 0), start: four[0].start, end: four[3].end, of: "the last twelve months" };
  }
  const row = [...shelf.years.values()].sort((a, b) => a.end.localeCompare(b.end)).at(-1);
  return row ? { ...row, of: `fiscal ${row.fy}` } : null;
}
