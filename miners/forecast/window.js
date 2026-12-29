import { DAYS, addDays, findDates, longDate, nextYear, weekday } from "../../lib/dates.js";
import { notCovered } from "../../lib/errors.js";

export const REACH_DAYS = 16;
const HOUR_MS = 3_600_000;
const COUNTS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, ten: 10, twelve: 12, couple: 2, few: 3 };
const count = (word) => COUNTS[word] ?? Number(word);
const NUMBER = "(\\d{1,3}|an?|one|two|three|four|five|six|seven|eight|ten|twelve|couple of|few)";
const PARTS = { morning: [6, 12], afternoon: [12, 18], evening: [18, 24], night: [18, 30], overnight: [18, 30] };

const at = (iso, hour = 0) => Date.parse(`${iso}T00:00:00Z`) + hour * HOUR_MS;
const hours = (now, length) => ({ from: Math.floor(now / HOUR_MS) * HOUR_MS, to: Math.floor(now / HOUR_MS) * HOUR_MS + length * HOUR_MS, label: `the next ${length} hours` });
const days = (first, last, label) => ({ from: at(first), to: at(addDays(last, 1)), label: label ?? (first === last ? longDate(first) : `${longDate(first)} to ${longDate(last)}`) });

// Read the time a question is about. "now" is the place's own clock, written as if it were UTC.
export function readWindow(text, windowHours, now) {
  const today = new Date(now).toISOString().slice(0, 10);
  const { dates, rest } = findDates(text, nextYear(today));
  const said = rest.replace(/[^a-z0-9' -]+/g, " ").replace(/\s+/g, " ");
  const reach = (window) => {
    if (window.to <= now) throw notCovered(`${window.label} is in the past. I give forecasts from now on.`);
    if (window.from >= at(addDays(today, REACH_DAYS))) throw notCovered(`${window.label} is too far ahead. Forecasts reach ${REACH_DAYS} days.`);
    return window;
  };
  const part = said.match(/\b(morning|afternoon|evening|overnight|night)\b/)?.[1];
  const day = (iso, name) => reach(part ? { from: at(iso, PARTS[part][0]), to: at(iso, PARTS[part][1]), label: `${name ? `${name} ` : ""}${part} (${longDate(iso)})` } : days(iso, iso, name ? `${name} (${longDate(iso)})` : undefined));
  if (dates.length > 1) return reach(days(dates.reduce((a, b) => (a < b ? a : b)), dates.reduce((a, b) => (a > b ? a : b))));
  if (dates.length === 1) return day(dates[0]);
  const ahead = said.match(new RegExp(`\\b${NUMBER}[ -]?(hours?|hrs?|h|days?|weeks?)\\b(?! ago)`));
  if (ahead) {
    const unit = ahead[2][0];
    const length = count(ahead[1].replace(" of", "")) * (unit === "h" ? 1 : unit === "d" ? 24 : 168);
    if (length > 0) return hours(now, Math.min(length, REACH_DAYS * 24));
  }
  const given = Number(windowHours);
  if (/\bday after tomorrow\b/.test(said)) return day(addDays(today, 2), "the day after tomorrow");
  if (/\btomorrow\b/.test(said)) return day(addDays(today, 1), "tomorrow");
  if (/\btonight\b/.test(said)) return { from: Math.max(at(today, 18), now - HOUR_MS), to: at(today, 30), label: "tonight" };
  if (/\bweekend\b/.test(said)) {
    const saturday = weekday(today) === 0 ? addDays(today, -1) : addDays(today, 6 - weekday(today));
    const first = /\bnext weekend\b/.test(said) && weekday(today) !== 0 ? addDays(saturday, weekday(today) >= 5 ? 7 : 0) : saturday;
    return reach({ ...days(first, addDays(first, 1)), label: `the weekend of ${longDate(first)}` });
  }
  const named = DAYS.findIndex((name) => new RegExp(`\\b(?:${name}|${name.slice(0, 3)})\\b`).test(said) && !(name === "sunday" && /\bsun\b/.test(said) && !/\bsunday\b/.test(said)) && !(name === "saturday" && /\bsat\b/.test(said) && !/\b(?:on|this|next) sat\b|saturday/.test(said)));
  if (named >= 0) return day(addDays(today, (named - weekday(today) + 7) % 7 || (/\bnext\b/.test(said) ? 7 : 0)));
  if (/\bnext week\b/.test(said)) return days(addDays(today, 8 - (weekday(today) || 7)), addDays(today, 14 - (weekday(today) || 7)), "next week");
  if (/\b(?:this|the|coming) week\b/.test(said)) return hours(now, 168);
  if (/\btoday\b/.test(said) && !(given > 0)) return day(today, "today");
  return hours(now, Number.isFinite(given) && given >= 1 ? Math.min(Math.round(given), REACH_DAYS * 24) : 24);
}
