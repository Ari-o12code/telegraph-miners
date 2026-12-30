import { notCovered } from "../../lib/errors.js";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const YEAR = "((?:19|20)\\d{2})";
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?";
const VAGUE = /\b(?:yesterday|today last year|last (?:week|month|quarter|year)|ago|historical|forecast|predict\w*|next (?:week|month|quarter|year)|tomorrow)\b/;

export const DAY_MS = 86_400_000;
export const isoDate = (year, month, day) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
export const addDays = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
export const weekday = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();
export const lastDayOf = (month) => addDays(isoDate(...nextMonth(month), 1), -1);

function nextMonth(month) {
  const [year, number] = month.split("-").map(Number);
  return number === 12 ? [year + 1, 1] : [year, number + 1];
}

const no = (message) => notCovered(message);
const monthNumber = (word) => MONTHS.indexOf(word.slice(0, 3)) + 1;

function real(year, month, day) {
  const iso = isoDate(year, month, day);
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) throw no("That date doesn't exist.");
  return iso;
}

// Read at most one date or month out of lower-case text. The rest of the text comes back without it.
export function readWhen(text, now = Date.now()) {
  const days = new Set();
  const months = new Set();
  let rest = text;
  const take = (pattern, use) => {
    rest = rest.replace(new RegExp(pattern, "g"), (...parts) => {
      use(parts);
      return " ";
    });
  };
  take(`\\b${YEAR}-(\\d{2})-(\\d{2})\\b`, ([, year, month, day]) => days.add(real(year, month, day)));
  take(`\\b${MONTH} ${DAY},? ${YEAR}\\b`, ([, month, day, year]) => days.add(real(year, monthNumber(month), day)));
  take(`\\b${DAY} (?:of )?${MONTH},? ${YEAR}\\b`, ([, day, month, year]) => days.add(real(year, monthNumber(month), day)));
  take(`\\b(\\d{1,2})/(\\d{1,2})/${YEAR}\\b`, ([, first, second, year]) => {
    if (Number(first) <= 12 && Number(second) <= 12 && first !== second) throw no("That date can be read two ways. Write it as year-month-day, for example 2025-03-04.");
    days.add(Number(first) > 12 ? real(year, second, first) : real(year, first, second));
  });
  take(`\\b${MONTH},? ${YEAR}\\b`, ([, month, year]) => months.add(isoDate(year, monthNumber(month), 1).slice(0, 7)));
  take(`\\b${YEAR}-(0[1-9]|1[0-2])\\b`, ([, year, month]) => months.add(`${year}-${month}`));

  if (days.size + months.size > 1) throw no("Ask for one date at a time.");
  if (VAGUE.test(rest) || new RegExp(`\\b${YEAR}\\b|\\b${MONTH} ${DAY}\\b|\\b${DAY} ${MONTH}\\b`).test(rest)) {
    throw no("Give an exact date with its year, for example 2025-03-04.");
  }
  const weekly = /\bweek (?:that )?end(?:ing|ed)\b/.test(rest) ? "ending" : /\bweekly\b|\bweek of\b/.test(rest) ? "any" : undefined;
  const [date] = days;
  const [month] = months;
  const today = new Date(now).toISOString().slice(0, 10);
  if ((date ?? month ?? "") > (date ? today : today.slice(0, 7))) throw no("That date hasn't happened yet, so there is no published rate for it.");
  return { when: { date, month, weekly }, rest };
}

const monthsBack = (iso, count) => {
  const [year, number] = iso.split("-").map(Number);
  const at = year * 12 + number - 1 - count;
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, "0")}`;
};
const COUNTS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

// Turn words like "yesterday" or "last month" into dates, and give a day with no year its latest one.
export function plainDates(text, now) {
  const today = new Date(now).toISOString().slice(0, 10);
  const back = (count, unit) => {
    if (unit === "day") return addDays(today, -count);
    if (unit === "week") return addDays(today, -7 * count);
    const there = monthsBack(today.slice(0, 7), unit === "year" ? 12 * count : count);
    const day = today.slice(8);
    return day > lastDayOf(there).slice(8) ? lastDayOf(there) : `${there}-${day}`;
  };
  const latest = (month, day) => {
    const year = Number(today.slice(0, 4));
    const iso = isoDate(year, month, day);
    return iso > today ? isoDate(year - 1, month, day) : iso;
  };
  return text
    .replace(/\b(\d{1,2}|an?|one|two|three|four|five|six) (day|week|month|year)s? ago\b/g, (_, count, unit) => back(COUNTS[count] ?? Number(count), unit))
    .replace(/\b(?:today|tomorrow)?\s*(?:this time |today )last year\b/g, back(1, "year"))
    .replace(/\byesterday(?:'s)?\b/g, addDays(today, -1))
    .replace(/\blast week(?:'s)?\b/g, addDays(today, -7))
    .replace(/\blast month(?:'s)?\b/g, monthsBack(today.slice(0, 7), 1))
    .replace(/\blast year(?:'s)?\b/g, String(Number(today.slice(0, 4)) - 1))
    .replace(/\b(?:this|the current) (?:week|month|year)(?:'s)?\b|\b(?:today|right now|currently|now)(?:'s)?\b/g, " ")
    .replace(new RegExp(`\\b${MONTH} ${DAY}\\b(?!,? ?\\d{4})`, "g"), (whole, month, day) => (Number(day) > 31 ? whole : latest(monthNumber(month), Number(day))))
    .replace(new RegExp(`\\b${DAY} (?:of )?${MONTH}(?!\\w)(?!,? ?\\d{4})`, "g"), (whole, day, month) => (Number(day) > 31 ? whole : latest(monthNumber(month), Number(day))))
    .replace(new RegExp(`\\b${today.slice(0, 4)}-${today.slice(5, 7)}\\b(?!-)`, "g"), " ");
}

const ORDER = { first: 1, second: 2, third: 3, fourth: 4 };
const QUARTER = /\b(?:q([1-4])|([1-4])q|(?:the )?(first|second|third|fourth)[- ]quarter)(?: of)?\b/;
// The first and last day of "2023" or "2023-Q3".
export function spanOf(period) {
  const [year, quarter] = period.split("-Q");
  if (!quarter) return [`${year}-01-01`, `${year}-12-31`];
  return [isoDate(year, quarter * 3 - 2, 1), lastDayOf(isoDate(year, quarter * 3, 1).slice(0, 7))];
}

// A bare year or a quarter of one, once no day or month is left in the text.
export function readYear(text, now) {
  const years = [...new Set([...text.matchAll(new RegExp(`\\b${YEAR}\\b(?!-)`, "g"))].map(([, year]) => year))];
  const thisYear = new Date(now).toISOString().slice(0, 4);
  if (years.length !== 1 || years[0] > thisYear) return { rest: text };
  const quarter = text.match(QUARTER);
  if (quarter) {
    const number = Number(quarter[1] ?? quarter[2]) || ORDER[quarter[3]];
    if (`${years[0]}-${String(number * 3 - 2).padStart(2, "0")}` > new Date(now).toISOString().slice(0, 7)) throw no("That quarter hasn't started yet, so there is no published rate for it.");
    return { year: `${years[0]}-Q${number}`, rest: text.replace(QUARTER, " ").replace(new RegExp(`\\b${years[0]}\\b`, "g"), " ") };
  }
  return { year: years[0], rest: text.replace(new RegExp(`\\b${years[0]}\\b`, "g"), " ") };
}
