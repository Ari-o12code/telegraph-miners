import { addDays, DAYS, findDates, latestYear, longDate, weekday } from "../../lib/dates.js";
import { badInput, notCovered, notFound, unavailable } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";
import { CODES, COIN_CODES, mentions, nameOf } from "./money.js";

const SPOT = "api.coinbase.com";
const DAILY = "api.frankfurter.dev";
const MAX_GAP = 0.05;
const MAX_AMOUNT = 1e15;
const SCALE = { k: 1e3, thousand: 1e3, lakh: 1e5, lakhs: 1e5, m: 1e6, mn: 1e6, million: 1e6, crore: 1e7, crores: 1e7, b: 1e9, bn: 1e9, billion: 1e9, trillion: 1e12, hundred: 100, dozen: 12 };
const ONES = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, "twenty-five": 25, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, half: 0.5 };
const NUMBER = "\\d[\\d.,' ]*\\d|\\d";
const FIGURE = new RegExp(`(-?)(${NUMBER}|\\.\\d+)\\s*(${Object.keys(SCALE).join("|")})?(?![a-z\\d])`, "i");
const SPELLED = new RegExp(`(?<![a-z])(?:(${Object.keys(ONES).join("|")}) ?)?(hundred|thousand|million|billion|trillion)(?: (thousand|million|billion))?(?![a-z])|(?<![a-z])(${Object.keys(ONES).join("|")})(?![a-z])`, "i");

// 1,234.56 and 1.234,56 and 1 234,56 all mean the same number.
function toNumber(digits) {
  let text = digits.replace(/[' ]/g, "");
  const [dot, comma] = [text.lastIndexOf("."), text.lastIndexOf(",")];
  if (dot >= 0 && comma >= 0) text = dot > comma ? text.replaceAll(",", "") : text.replaceAll(".", "").replace(",", ".");
  else if (comma >= 0) text = /^\d{1,3}(,\d{2,3})*,\d{3}$/.test(text) ? text.replaceAll(",", "") : text.replace(",", ".");
  else if (/^\d{1,3}(\.\d{3}){2,}$/.test(text)) text = text.replaceAll(".", "");
  return Number(text);
}

export function readAmount(text) {
  const figure = text.match(FIGURE);
  if (figure) {
    const value = toNumber(figure[2]) * (SCALE[figure[3]?.toLowerCase()] ?? 1);
    if (!Number.isFinite(value)) return null;
    return figure[1] ? -value : value;
  }
  const spelled = text.match(SPELLED);
  if (!spelled) return null;
  if (spelled[4]) return ONES[spelled[4].toLowerCase()];
  return (ONES[spelled[1]?.toLowerCase()] ?? 1) * SCALE[spelled[2].toLowerCase()] * (SCALE[spelled[3]?.toLowerCase()] ?? 1);
}

// The amount written next to one currency in a sentence: "100 euros", "$1,500", "USD 20".
const BEFORE = new RegExp(`((?:-?(?:${NUMBER}|\\.\\d+)\\s*(?:${Object.keys(SCALE).join("|")})?)|(?<![a-z])(?:(?:${Object.keys(ONES).join("|")})(?: (?:hundred|thousand|million|billion))*|hundred|thousand|million))\\s*(?:units? of |of )?(?:the )?$`, "i");
const AFTER = new RegExp(`^\\s?(-?(?:${NUMBER}|\\.\\d+)\\s*(?:${Object.keys(SCALE).join("|")})?)(?![a-z\\d-])`, "i");
function amountBy(text, { at, end }) {
  const near = text.slice(0, at).match(BEFORE)?.[1] ?? text.slice(end).match(AFTER)?.[1];
  return near === undefined ? null : readAmount(near);
}

// Which way a sentence converts. The currency with the amount is the one to convert from.
export function readPair(input) {
  const text = input.replace(/\b([A-Z]{3})([A-Z]{3})\b/g, (word, a, b) => (CODES.has(a) && CODES.has(b) ? `${a} ${b}` : word));
  const seen = mentions(text);
  const first = [...new Map(seen.map((one) => [one.code, one]).reverse()).values()].sort((a, b) => a.at - b.at);
  if (first.length !== 2) return null;
  const [one, two] = first.map(({ code }) => ({ code, amount: seen.filter((each) => each.code === code).map((each) => amountBy(text, each)).find((amount) => amount !== null) ?? null }));
  if (two.amount !== null && one.amount === null) return { from: two.code, to: one.code, amount: two.amount };
  if (one.amount === null && /\bhow many\b/i.test(text.slice(0, first[0].at))) return { from: two.code, to: one.code, amount: null };
  return { from: one.code, to: two.code, amount: one.amount };
}

function readCurrency(text, side) {
  const codes = [...new Set(mentions(text).map(({ code }) => code))];
  if (codes.length === 1) return codes[0];
  const alone = text.trim().toUpperCase();
  if (CODES.has(alone)) return alone;
  if (/^[A-Z]{3,5}$/.test(alone)) throw notCovered(`${alone} is not a currency I have a rate for.`);
  throw badInput(`${side} must be one currency, for example EUR.`);
}

const CURRENT = /^(?:now|today|current|currently|latest|live|present|right now|spot)$/i;
function readDay(date, question, today) {
  const said = date && !CURRENT.test(date.trim()) ? date : question ?? "";
  const { dates, wrong } = findDates(said, latestYear(today));
  if (dates.length === 0) {
    if (/\byesterday\b/i.test(said)) return addDays(today, -1);
    const named = said.match(new RegExp(`\\b(?:last|on|past) (${DAYS.join("|")})\\b`, "i"))?.[1].toLowerCase();
    if (named) return addDays(today, -(((weekday(today) - DAYS.indexOf(named) + 6) % 7) + 1));
    if (said === date && (wrong || !/\b(?:now|today|current|latest|live)\b/i.test(said))) throw badInput("date must be a day, for example 2025-06-30.");
    return null;
  }
  const [day] = dates;
  if (day > today) throw notCovered(`${longDate(day)} hasn't come yet, so there is no rate for it.`);
  return day === today ? null : day;
}

export function readRequest({ from_currency, to_currency, amount, date, question }, today = new Date().toISOString().slice(0, 10)) {
  // from_currency is the whole question when the fields alone didn't settle it.
  const sentence = from_currency === question ? readPair(question) : null;
  if (from_currency === question && !sentence) throw badInput("Name the two currencies, for example from EUR to USD.");
  const from = sentence?.from ?? readCurrency(from_currency, "from_currency");
  const to = sentence?.to ?? readCurrency(to_currency, "to_currency");
  const asked = question ? readPair(question) : null;
  const within = amount === undefined ? (sentence ? sentence.amount : readAmount(from_currency) ?? (asked?.from === from ? asked.amount : null)) : readAmount(amount);
  if (amount !== undefined && within === null) throw badInput("amount must be a number, for example 100.");
  // An amount of 1 is often filled in for the asker, so the question's own amount wins over it.
  const value = (within === 1 && asked?.from === from ? asked.amount : null) ?? within ?? 1;
  if (value < 0 || value > MAX_AMOUNT) throw badInput("amount must be from 0 to 1,000,000,000,000,000.");
  return { from, to, amount: value, day: readDay(date, question, today) };
}

// A yes or no when the question sets the result a limit: "is it more than 900 euros?"
export function verdict(question, to, result) {
  const [, word, rest] = question?.match(/\b(more than|greater than|higher than|over|above|exceeds?|at least|less than|lower than|under|below|at most)\s+(.{1,60})/i) ?? [];
  if (!word || mentions(rest)[0]?.code !== to) return "";
  const limit = readAmount(rest);
  if (limit === null) return "";
  const up = !/less|lower|under|below|most/i.test(word);
  return (up ? result > limit : result < limit) || (/^at /i.test(word) && result === limit) ? "Yes. " : "No. ";
}

const ask = async (host, path, name) => (await fetchJson(`https://${host}${path}`, { name, hosts: [host], timeoutMs: 8000, maxBytes: 200_000 })).data;
const positive = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null);

// Units of each currency for one US dollar.
export async function loadSpot() {
  const reply = await ask(SPOT, "/v2/exchange-rates?currency=USD", "Coinbase");
  if (reply?.data?.currency !== "USD" || !reply.data.rates) throw unavailable("Coinbase did not send its rates.");
  return { rates: new Map(Object.entries(reply.data.rates).filter(([code]) => CODES.has(code)).map(([code, value]) => [code, positive(value)])), at: new Date().toISOString() };
}

export async function loadDaily(day) {
  const rows = await ask(DAILY, `/v2/rates?base=USD${day ? `&date=${day}` : ""}`, "Frankfurter");
  if (!Array.isArray(rows)) throw unavailable("Frankfurter did not send its rates.");
  return new Map(rows.filter((row) => row?.base === "USD" && CODES.has(row.quote) && positive(row.rate) && /^\d{4}-\d\d-\d\d$/.test(row.date)).map((row) => [row.quote, { rate: Number(row.rate), day: row.date }]));
}

const tidy = (value) => (value === 0 ? 0 : Math.abs(value) >= 1 ? Number(value.toFixed(4)) : Number(value.toPrecision(8)));
const said = (value) => (value >= 1 ? value.toLocaleString("en-US", { maximumFractionDigits: 2 }) : String(Number(value.toPrecision(6))));

export async function convert(params, { spot = loadSpot, daily = loadDaily, today } = {}) {
  const { from, to, amount, day } = readRequest(params, today);
  const legs = [from, to].filter((code) => code !== "USD");
  const table = async (load) => load().catch((error) => { if (error?.status !== 503) throw error; return null; });
  let rate;
  let source;
  let when;
  let reference = null;
  let referenceDay = null;
  if (from === to) [rate, source, when] = [1, "same currency", day ?? new Date().toISOString()];
  else {
    const [live, listed] = await Promise.all([day ? null : table(spot), table(() => daily(day))]);
    const cross = (units) => { const [a, b] = [from, to].map((code) => (code === "USD" ? 1 : units(code) ?? null)); return a && b ? b / a : null; };
    const now = live && cross((code) => live.rates.get(code));
    reference = listed && cross((code) => listed.get(code)?.rate);
    if (reference) referenceDay = legs.map((code) => listed.get(code).day).sort()[0];
    if (!now && !reference) {
      if (day && listed) throw notFound(`I have no ${legs.find((code) => !listed.has(code)) ?? from} rate for ${longDate(day)}.`);
      throw unavailable("Neither rate source has both currencies right now. Try again shortly.");
    }
    const apart = now && reference && !legs.some((code) => COIN_CODES.has(code)) && Math.abs(now / reference - 1) > MAX_GAP;
    const spotWins = now && !apart;
    rate = spotWins ? now : reference;
    source = spotWins ? "Coinbase spot rates" : "Central bank rates, through Frankfurter";
    when = spotWins ? live.at : referenceDay;
  }
  const result = tidy(amount * rate);
  // The daily rate most accountants use, beside a live one.
  const beside = source.startsWith("Coinbase") && reference !== null && !legs.some((code) => COIN_CODES.has(code)) ? ` The central banks' daily rate for ${longDate(referenceDay)} gives ${said(tidy(amount * reference))} ${to}.` : "";
  const on = when.length > 10 ? `at ${when.slice(0, 16).replace("T", " ")} UTC` : `on ${longDate(when)}`;
  return {
    from_currency: from, to_currency: to, amount, converted_amount: result, rate: Number(rate.toPrecision(8)), inverse_rate: Number((1 / rate).toPrecision(8)),
    from_name: nameOf(from), to_name: nameOf(to), daily_reference_rate: reference === null ? null : Number(reference.toPrecision(8)), as_of: when, source,
    answer: `${verdict(params.question, to, result)}${said(amount)} ${from} ${day ? "was" : "is"} ${said(result)} ${to} ${on}, at ${Number(rate.toPrecision(6))} ${to} for 1 ${from}. Source: ${source}.${beside}`,
  };
}
