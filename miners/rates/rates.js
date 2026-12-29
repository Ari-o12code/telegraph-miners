import { PublicError, notCovered, notFound, unavailable } from "../../lib/errors.js";
import { DEBT_NAMES } from "./debt.js";
import { isPrimeBased, isSba, isStudentLoan, primeBased, sbaLoan, studentLoan } from "./loans.js";
import { OTHER_PLACE, OTHER_PRODUCT, matchRate, matchSeries } from "./match.js";
import { averageOf, matchMore, quoteMore } from "./more.js";
import { pastValue } from "./past.js";
import { rewrite } from "./rewrite.js";
import { SOURCES } from "./sources.js";
import { DAY_MS, plainDates, readWhen, readYear } from "./when.js";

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

const refused = (error) => error instanceof PublicError && error.status !== 503;
const tidy = (input) => input.toLowerCase().replace(/\bfreddie mac\b(?!.*mortgage)/, "freddie mac mortgage").replace(/[‐‑–—]/g, "-").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();

// Vague names that people use for one well-known rate. The answer says which one it is.
const USUAL = [
  [/\bfed(?:eral reserve)?(?:'s)? (?:policy |interest |key |benchmark |target )*rate\b|\bfed(?:eral)? funds target\b(?!.*\b(?:upper|lower)\b)|\b(?:us|united states|american?) (?:policy|benchmark|key|central bank|interest) (?:interest )?rate\b/, "upper limit of the fed funds target range"],
  [/\bmortgage\b(?!.*\b(?:15|fifteen|30|thirty|arm|adjustable)\b)/, "30-year mortgage"],
  [/\b(?:us )?treasury (?:yield|rate)s?\b(?!.*\b(?:\d+|two|three|five|seven|ten|twenty|thirty)[- ]?(?:mo|y))/, "10-year treasury yield"],
];

async function widen(input, loadSource, loadPast, now, reason) {
  if (isStudentLoan(tidy(input))) return studentLoan(tidy(input), now);
  let text = plainDates(tidy(input), now);
  let year;
  const read = (from) => { const { when, rest } = readWhen(from, now); return { ...when, rest: rest.replace(/\s+/g, " ").trim() }; };
  let when;
  try {
    when = read(text);
  } catch (error) {
    ({ year, rest: text } = readYear(text, now));
    if (!year) throw error;
    when = read(text);
  }
  if (isSba(when.rest) || isPrimeBased(when.rest)) {
    const at = when.date ? ` on ${when.date}` : when.month || year ? ` in ${when.month ?? year}` : "";
    const prime = await one(`prime rate${at}`, loadSource, loadPast, now);
    return isSba(when.rest) ? sbaLoan(when.rest, prime) : primeBased(prime);
  }
  const more = matchMore(when.rest);
  if (more) return quoteMore(more, { ...when, year }, now);
  const seriesOf = (words) => { try { return matchSeries(words, {}); } catch { return null; } };
  // The usual meaning is an American one, so it can't stand for another place or product.
  const usual = OTHER_PLACE.test(when.rest) || OTHER_PRODUCT.test(when.rest) ? null : USUAL.find(([pattern]) => pattern.test(when.rest));
  const series = seriesOf(when.rest) ?? seriesOf(usual?.[1] ?? "");
  if (!series) throw reason;
  if (year || (when.month && !series.startsWith("debt_"))) return quoteMore(averageOf(series, titleOf(series)[1]), { month: when.month, year }, now);
  return publish({ series, date: when.date, month: when.month }, loadSource, loadPast, now);
}

// Two rates in one question get an answer each.
async function both(input, loadSource, loadPast, now) {
  const halves = tidy(input).split(/\s+(?:and|vs\.?|versus|compared (?:to|with))\s+(?:the\s+)?/);
  if (halves.length !== 2) return null;
  const found = [];
  for (const half of halves) found.push(await one(half, loadSource, loadPast, now));
  return { ...found[0], others: [found[1]], answer: found.map(({ answer }) => answer).join(" ") };
}

async function one(input, loadSource, loadPast, now) {
  let matched;
  try {
    matched = matchRate(input, now);
  } catch (error) {
    if (!refused(error)) throw error;
    return widen(input, loadSource, loadPast, now, error);
  }
  return publish(matched, loadSource, loadPast, now);
}

// Answer with the newest published value, or the one for the date asked about.
export async function quote(asked, loadSource, loadPast, now = Date.now()) {
  const { text, notes } = rewrite(asked);
  const found = await quoteText(text, loadSource, loadPast, now);
  return notes.length > 0 ? { ...found, answer: [found.answer, ...notes].join(" ") } : found;
}

async function quoteText(input, loadSource, loadPast, now) {
  try {
    return await one(input, loadSource, loadPast, now);
  } catch (error) {
    if (!refused(error)) throw error;
    const pair = await both(input, loadSource, loadPast, now).catch(() => null);
    if (pair) return pair;
    throw error;
  }
}

// FRED republishes most of these rates, so it stands in when the first source can't answer.
async function publish(matched, loadSource, loadPast, now) {
  try {
    return await fromPublisher(matched, loadSource, loadPast, now);
  } catch (error) {
    if (!(error instanceof PublicError) || matched.weekly || matched.month) throw error;
    let stand;
    try {
      stand = averageOf(matched.series, titleOf(matched.series)[1]);
    } catch {
      throw error;
    }
    return quoteMore(stand, { date: matched.date }, now).catch(() => { throw error; });
  }
}

async function fromPublisher({ series, date, month, weekly }, loadSource, loadPast, now) {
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
