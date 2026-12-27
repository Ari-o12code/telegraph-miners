import { notFound, unavailable } from "../../lib/errors.js";
import { fetchJson, fetchText } from "../../lib/upstream.js";
import { DEBT_NAMES } from "./debt.js";
import { parseNyFed } from "./sources.js";
import { DAY_MS, addDays, lastDayOf, weekday } from "./when.js";

const TREASURY = "home.treasury.gov";
const FISCAL = "api.fiscaldata.treasury.gov";
const FED = "www.federalreserve.gov";
const NYFED = "markets.newyorkfed.org";
const FREDDIE = "www.freddiemac.com";
// The Fed's own package of weekly averages: fed funds, prime and primary credit.
const WEEKLY_PACKAGE = "8e83f7f17c5cea4d190d85ae6737639f";
const WEEKLY_CODES = { effr: "RIFSPFF_N.WW", prime: "RIFSPBLP_N.WW", discount: "RIFSRP_F02_N.WW" };
const LOOK_BACK = 6;
const RECENT_DAYS = 14;
const WEDNESDAY = 3;

const usDate = (iso) => `${iso.slice(5, 7)}/${iso.slice(8)}/${iso.slice(0, 4)}`;
const isRate = (value) => Number.isFinite(value) && value > -5 && value < 100;
const toRate = (cell) => (/^-?\d*\.?\d+$/.test(cell ?? "") ? Number(cell) : NaN);
const cellsOf = (line) => line.split(",").map((cell) => cell.replace(/"/g, "").trim());

function lineStarting(text, start) {
  const at = text.indexOf(`\n${start},`);
  if (at === -1) return null;
  const end = text.indexOf("\n", at + 1);
  return text.slice(at + 1, end === -1 ? undefined : end).trim();
}

async function fromTreasuryCurve(series, date, load) {
  const [kind, tenor] = series.split("_");
  const type = kind === "tips" ? "daily_treasury_real_yield_curve" : "daily_treasury_yield_curve";
  const label = tenor.replace("-month", " mo").replace("-year", " yr");
  for (let back = 0; back <= LOOK_BACK; back += 1) {
    const day = addDays(date, -back);
    const year = day.slice(0, 4);
    const text = await load(`${type} ${year}`, async () => (await fetchText(
      `https://${TREASURY}/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${year}/all?type=${type}&field_tdr_date_value=${year}&page&_format=csv`,
      { name: "The US Treasury", hosts: [TREASURY] },
    )).text);
    const columns = cellsOf(text.slice(0, text.indexOf("\n")).toLowerCase());
    if (columns[0] !== "date") throw unavailable("The Treasury's file has changed, so I can't read it safely.");
    const line = lineStarting(text, usDate(day));
    const value = line ? toRate(cellsOf(line)[columns.indexOf(label)]) : NaN;
    if (isRate(value)) return { value, date: day };
  }
  return null;
}

async function fromFreddie(series, { date: asked, weekly }, load) {
  // The survey comes out once a week, so "the week of" a day means that Monday to Sunday.
  const date = weekly === "any" ? addDays(asked, (7 - weekday(asked)) % 7) : asked;
  const text = await load("pmms", async () => (await fetchText(`https://${FREDDIE}/pmms/docs/PMMS_history.csv`, { name: "Freddie Mac", hosts: [FREDDIE] })).text);
  const column = cellsOf(text.slice(0, text.indexOf("\n")).toLowerCase()).indexOf(series);
  if (column === -1) throw unavailable("Freddie Mac's file has changed, so I can't read it safely.");
  for (let back = 0; back <= LOOK_BACK; back += 1) {
    const day = addDays(date, -back);
    const [year, month, number] = day.split("-").map(Number);
    const line = lineStarting(text, `${month}/${number}/${year}`);
    const value = line ? toRate(cellsOf(line)[column]) : NaN;
    if (isRate(value)) return { value, date: day };
  }
  return null;
}

async function fromNyFed(series, date, load) {
  const from = addDays(date, -LOOK_BACK);
  const data = await load(`nyfed ${date}`, async () => (await fetchJson(
    `https://${NYFED}/api/rates/all/search.json?startDate=${from}&endDate=${date}&type=rate`,
    { name: "The New York Fed", hosts: [NYFED] },
  )).data);
  const days = [...new Set((data?.refRates ?? []).map((rate) => rate.effectiveDate))].filter((day) => day >= from && day <= date).sort().reverse();
  for (const day of days) {
    const found = parseNyFed({ refRates: data.refRates.filter((rate) => rate.effectiveDate === day) }, false)[series];
    if (found) return found;
  }
  return null;
}

async function weeklyValue(series, wednesday, load) {
  const text = await load(`weekly ${wednesday}`, async () => (await fetchText(
    `https://${FED}/datadownload/Output.aspx?rel=H15&series=${WEEKLY_PACKAGE}&lastobs=&from=${usDate(addDays(wednesday, -LOOK_BACK))}&to=${usDate(wednesday)}&filetype=csv&label=include&layout=seriescolumn`,
    { name: "The Federal Reserve", hosts: [FED] },
  )).text);
  const header = text.split(/\r?\n/).find((line) => /^"?time period/i.test(line));
  if (!header) return null;
  const column = cellsOf(header).indexOf(WEEKLY_CODES[series]);
  if (column === -1) throw unavailable("The Federal Reserve's file has changed, so I can't read it safely.");
  const line = lineStarting(text, wednesday);
  const value = line ? toRate(cellsOf(line)[column]) : NaN;
  return isRate(value) ? value : null;
}

const wednesdayFrom = (date) => addDays(date, (WEDNESDAY - weekday(date) + 7) % 7);

async function fromWeekly(series, { date, weekly }, load, recent, now) {
  const wednesday = wednesdayFrom(date);
  if (weekly) {
    if (weekly === "ending" && date !== wednesday) {
      throw notFound(`The Federal Reserve's weekly averages end on Wednesdays. Ask for the week ending ${addDays(wednesday, -7)} or ${wednesday}.`);
    }
    const value = await weeklyValue(series, wednesday, load);
    return value === null ? null : { value, date: wednesday, weekly: true };
  }
  const listed = now - Date.parse(date) < RECENT_DAYS * DAY_MS ? (await recent())[series]?.days?.[date] : undefined;
  if (listed !== undefined) return { value: listed, date };
  const average = await weeklyValue(series, wednesday, load);
  if (average === null) return null;
  // These rates move in quarter points, so any other average means a change inside that week.
  if (Math.abs(average * 4 - Math.round(average * 4)) > 1e-9) {
    throw notFound(`That rate changed during the week ending ${wednesday}, when it averaged ${average.toFixed(2)}%. I can't tell its value on ${date} from the weekly figures.`);
  }
  return { value: average, date };
}

async function fromDebt(series, { date, month }, load, now) {
  const today = new Date(now).toISOString().slice(0, 10);
  const until = month ? lastDayOf(month) : date ?? today;
  const data = await load(`debt ${until}`, async () => (await fetchJson(
    `https://${FISCAL}/services/api/fiscal_service/v2/accounting/od/avg_interest_rates?fields=record_date,security_desc,avg_interest_rate_amt&filter=record_date:gte:${addDays(until, -70)},record_date:lte:${until}&sort=-record_date&page[size]=100`,
    { name: "The US Treasury", hosts: [FISCAL] },
  )).data);
  const row = (data?.data ?? []).find((entry) => entry.security_desc === DEBT_NAMES[series]);
  const value = toRate(row?.avg_interest_rate_amt);
  if (!isRate(value)) return null;
  // Each figure is for a month's last day. Don't pass off an older month as the one asked for.
  const wanted = until === lastDayOf(until.slice(0, 7)) ? until : lastDayOf(addDays(`${until.slice(0, 7)}-01`, -1).slice(0, 7));
  if ((date || month) && row.record_date.slice(0, 7) !== wanted.slice(0, 7)) return null;
  return { value, date: row.record_date };
}

const NAMES = {
  curve: "US Treasury daily par yield curve", pmms: "Freddie Mac PMMS", nyfed: "Federal Reserve Bank of New York", weekly: "Federal Reserve H.15", debt: "US Treasury Fiscal Data",
};

// One published value for a past date, week or month, or null when none was published.
export async function pastValue(series, when, { load, recent, now }) {
  const pick = /^(?:cmt|tips)_/.test(series) ? "curve" : /^pmms/.test(series) ? "pmms" : /^debt_/.test(series) ? "debt" : series === "prime" || series === "discount" || when.weekly ? "weekly" : "nyfed";
  const found = await {
    curve: () => fromTreasuryCurve(series, when.date, load),
    pmms: () => fromFreddie(series, when, load),
    nyfed: () => fromNyFed(series, when.date, load),
    weekly: () => fromWeekly(series, when, load, recent, now),
    debt: () => fromDebt(series, when, load, now),
  }[pick]();
  return { found, source: NAMES[pick] };
}
