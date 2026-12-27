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
