import { addDays, findDates, weekday } from "../../lib/dates.js";

const HOLIDAYS = /-(?:01-01|12-25)$/;
export const open = (iso) => weekday(iso) !== 0 && weekday(iso) !== 6 && !HOLIDAYS.test(iso);
// The date so many days after another, counting only working days unless told otherwise.
export function after(iso, days, working = true) {
  let date = iso;
  for (let left = days; left > 0;) { date = addDays(date, 1); if (!working || open(date)) left -= 1; }
  return date;
}
export const span = ([low, high], unit) => `${low === high ? low : `${low} to ${high}`} ${unit}${high === 1 ? "" : "s"}`;
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export function dayIn(text, today, ahead) {
  const plain = text.toLowerCase();
  if (/\bchristmas eve\b/.test(plain)) return `${today.slice(0, 4)}-12-24`;
  if (/\bchristmas\b/.test(plain)) return `${today.slice(0, 4)}-12-25`;
  if (/\bnew year'?s eve\b/.test(plain)) return `${today.slice(0, 4)}-12-31`;
  if (/\bnew year\b/.test(plain)) return `${Number(today.slice(0, 4)) + (today.slice(5) > "01-31" ? 1 : 0)}-01-01`;
  if (/\btoday\b/.test(plain)) return today;
  if (/\btomorrow\b/.test(plain)) return addDays(today, 1);
  if (/\byesterday\b/.test(plain)) return addDays(today, -1);
  const [date] = findDates(text, (month, day) => { const year = Number(today.slice(0, 4)); const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`; return Date.parse(iso) < Date.parse(today) - 200 * 86_400_000 ? year + 1 : year; }).dates;
  if (date) return date;
  const day = WEEKDAYS.findIndex((name) => new RegExp(`\\b${name}\\b`).test(plain));
  if (day < 0) return null;
  const gap = (day - weekday(today) + 7) % 7;
  return ahead ? addDays(today, gap || 7) : addDays(today, gap > 3 ? gap - 7 : gap);
}
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\\w*";
export const DATE = `(?:(?:on |this |next |last )?(?:today|tomorrow|yesterday|christmas(?: eve)?|(?:the )?new year(?:'?s(?: day| eve)?)?|(?:mon|tues|wednes|thurs|fri|satur|sun)day\\b(?:,? (?:the )?\\d{1,2}(?:st|nd|rd|th)?(?: of)? ${MONTH}(?:,? \\d{4})?|,? ${MONTH} \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?)?|\\d{4}-\\d\\d-\\d\\d|\\d{1,2}(?:st|nd|rd|th)? (?:of )?${MONTH}(?:,? \\d{4})?|${MONTH} \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?))`;
const LEAVES = /\b(?:ship(?:s|ped|ping|ment|_?date)?|sent|sending|send|leav\w+|left|depart\w*|dispatch\w*|mail(?:ed|ing)?|post(?:ed|ing)?|pick(?:ed)?(?: (?:it|them|the \w+))? ?up|hand(?:ed)? over|drop(?:ped)? off|order(?:ed)?|sail\w*|collected|tendered)\b/i;
const WANTED = /\b(?:by|before|deadline(?: is| of)?|arriv\w+ (?:on|by|before)|arrives?|arriving|deliver\w* (?:on|by|before)|in time for|until|due(?: on)?|there (?:on|by)|need\w* it(?: on)?)\s+(?:the )?$/i;
const NEED = /\b(?:need\w*|want\w*|must|have to have|due|deadline|arriv\w*|get(?:s)? there|be (?:there|here)|event|party|birthday|wedding|meeting)\b/i;
// How far back in the same sentence a word stands, or -1.
const back = (lead, pattern) => { const all = [...lead.matchAll(new RegExp(pattern.source, "gi"))]; return all.length ? all.at(-1).index : -1; };
// The day it ships, and the day it is wanted by.
const wants = (before) => {
  if (WANTED.test(before.slice(-26))) return true;
  const lead = before.split(/[.!?]\s/).at(-1);
  return back(lead, NEED) > back(lead, LEAVES);
};
export function days(text, today) {
  const dates = [...text.matchAll(new RegExp(`\\b${DATE}`, "gi"))].map((match) => ({ said: match[0], wanted: wants(text.slice(0, match.index)) }));
  const wanted = dates.find((one) => one.wanted);
  const shipped = LEAVES.test(text) ? dates.find((one) => !one.wanted) : null;
  const start = shipped ? dayIn(shipped.said, today, /\bnext\b/i.test(shipped.said) || /\b(?:will|going to|if|when|plan\w*)\b/i.test(text)) : null;
  return { start, due: wanted ? dayIn(wanted.said, start ?? today, true) : null };
}

// Working days back from a date.
export function before(iso, days, working) {
  let date = iso;
  for (let left = days; left > 0;) { date = addDays(date, -1); if (!working || open(date)) left -= 1; }
  while (working && !open(date)) date = addDays(date, -1);
  return date;
}
