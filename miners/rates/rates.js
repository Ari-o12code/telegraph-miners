import { notCovered, notFound, unavailable } from "../../lib/errors.js";
import { DEBT_NAMES } from "./debt.js";
import { matchRate } from "./match.js";
import { pastValue } from "./past.js";
import { SOURCES } from "./sources.js";
import { DAY_MS } from "./when.js";

const TITLES = {
  prime: ["h15", "The US bank prime loan rate"],
  discount: ["h15", "The Fed's discount window primary credit rate"],
  pmms30: ["pmms", "Freddie Mac's average 30-year fixed mortgage rate"],
  pmms15: ["pmms", "Freddie Mac's average 15-year fixed mortgage rate"],
  sofr: ["nyfed", "SOFR"],
  sofr_30d: ["nyfed", "The 30-day average SOFR"],
  sofr_90d: ["nyfed", "The 90-day average SOFR"],
  sofr_180d: ["nyfed", "The 180-day average SOFR"],
  effr: ["nyfed", "The effective federal funds rate"],
  target_upper: ["nyfed", "The upper limit of the fed funds target range"],
  target_lower: ["nyfed", "The lower limit of the fed funds target range"],
  obfr: ["nyfed", "The overnight bank funding rate"],
  tgcr: ["nyfed", "The tri-party general collateral rate"],
  bgcr: ["nyfed", "The broad general collateral rate"],
};

function titleOf(series) {
  if (TITLES[series]) return TITLES[series];
  if (DEBT_NAMES[series]) return [null, `The average interest rate on ${DEBT_NAMES[series]}`];
  const [kind, tenor] = series.split("_");
  return ["h15", `The ${tenor} ${kind === "tips" ? "inflation-indexed " : ""}US Treasury constant maturity yield`];
}

const niceDate = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

const MAX_DEBT_AGE_DAYS = 50;

async function latest(series, sourceKey, loadSource, now) {
  const source = SOURCES[sourceKey];
  const found = (await loadSource(sourceKey))[series];
  if (!found) throw unavailable(`${source.name} has no current value for that rate.`);
  checkAge(found, source, now);
  return { found, source: source.name };
}

function checkAge({ date }, { name, maxAgeDays }, now) {
  if (now - Date.parse(date) > maxAgeDays * DAY_MS) {
    throw unavailable(`The newest value I can get from ${name} is from ${niceDate(date)}, which is too old to call current.`);
  }
}

// Answer with the newest published value, or the one for the date asked about.
export async function quote(input, loadSource, loadPast, now = Date.now()) {
  const { series, date, month, weekly } = matchRate(input, now);
  if (weekly && !date && !series.startsWith("pmms")) throw notCovered("Say which week, for example the week ending 2026-12-16.");
  const [sourceKey, title] = titleOf(series);
  const asked = date || month;
  const past = asked || sourceKey === null
    ? await pastValue(series, { date, month, weekly }, { load: loadPast, recent: () => loadSource("h15"), now })
    : await latest(series, sourceKey, loadSource, now);
  const { found, source } = past;
  if (!found) throw notFound(`${source} has no published value of that rate for ${date ? niceDate(date) : month ?? "now"}.`);
  if (!asked && sourceKey === null) checkAge(found, { name: source, maxAgeDays: MAX_DEBT_AGE_DAYS }, now);

  const shown = found.value.toFixed(Math.max(2, (String(found.value).split(".")[1] ?? "").length));
  const points = Number((found.value * 100).toFixed(4));
  const when = found.weekly ? `for the week ending ${niceDate(found.date)}` : `${asked ? "on" : "as of"} ${niceDate(found.date)}`;
  const moved = date && !weekly && !found.weekly && found.date !== date ? ` Nothing was published for ${niceDate(date)}, so this is the last value before it.` : "";
  const week = weekly && found.weekly && found.date !== date ? ` Its weeks end on Wednesdays, and ${niceDate(date)} falls in this one.` : "";
  return {
    rate_pct: found.value,
    unit: "percent",
    basis_points: points,
    series,
    period: found.weekly ? "weekly average" : series.startsWith("debt_") ? "month end" : series.startsWith("pmms") ? "weekly survey" : "daily",
    as_of: found.date,
    source,
    answer: `${shown}%. ${title} ${found.weekly ? "averaged" : "was"} ${shown}% (${points} basis points) ${when}, from ${source}.${moved}${week}`,
  };
}
