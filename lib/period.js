import { addDays, findDates, findMonth, latestYear } from "./dates.js";

const COUNT = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, couple: 2, few: 3 };
const DAYS = { day: 1, week: 7, month: 30.44, quarter: 91.3, year: 365.25 };
const BACK = /\b(?:last|past|previous|recent|trailing|prior|latest)\s+(?:(\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|couple(?: of)?|few)[\s-]+)?(?:calendar\s+)?(day|week|month|quarter|year)s?\b|\b(\d+)[\s-]*(day|week|month|quarter|year)s?\s+(?:ago|back|window|lookback|period)\b|\b(\d+)\s*(d|w|m|mo|y)\b/i;
const SHORT = { d: "day", w: "week", m: "month", mo: "month", y: "year" };

// "Six months to 3 May 2026": a stretch that ends on the day named.
const ENDS = /\b(?:(\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve)[\s-]+)?(day|week|month|quarter|year)s?[\s-]+(?:up )?(?:to|through|until|till|ending(?: on)?|before)\b/i;

// The dates a period in words covers, as [first, last], or null when it names none.
export function readPeriod(text, today) {
  const asked = text.replace(/\s+/g, " ");
  const year = Number(today.slice(0, 4));
  const { dates } = findDates(asked, latestYear(today));
  const until = (day) => (day > today ? today : day);
  if (dates.length > 1) return [dates[0], dates.at(-1)].sort();
  const ends = dates.length === 1 && !/\b(?:fiscal|financial)\b/i.test(asked) && asked.match(ENDS);
  if (ends) return [addDays(dates[0], -Math.round((COUNT[ends[1]?.toLowerCase()] ?? Number(ends[1] ?? 1)) * DAYS[ends[2].toLowerCase()])), until(dates[0])];
  if (dates.length === 1) return /\b(?:since|from|after|starting|begin\w*)\b/i.test(asked) ? [dates[0], today] : /\b(?:before|until|till|up to|through|by|as (?:of|at))\b/i.test(asked) ? [addDays(dates[0], -365), dates[0]] : [dates[0], dates[0]];
  const quarter = asked.match(/\bq([1-4])[\s,]*(?:of\s+)?((?:19|20)\d{2})?\b|\b(first|second|third|fourth) quarter(?: of)?[\s,]*((?:19|20)\d{2})?/i);
  if (quarter) {
    const which = Number(quarter[1]) || ["first", "second", "third", "fourth"].indexOf(quarter[3].toLowerCase()) + 1;
    const of = Number(quarter[2] ?? quarter[4]) || year;
    const first = `${of}-${String(which * 3 - 2).padStart(2, "0")}-01`;
    const last = addDays(which === 4 ? `${of + 1}-01-01` : `${of}-${String(which * 3 + 1).padStart(2, "0")}-01`, -1);
    return [first, until(last)];
  }
  const back = asked.match(BACK);
  if (back) {
    const unit = (back[2] ?? back[4] ?? SHORT[back[6]?.toLowerCase()] ?? "month").toLowerCase();
    const word = (back[1] ?? back[3] ?? back[5] ?? "1").toLowerCase().replace(" of", "");
    return [addDays(today, -Math.round((COUNT[word] ?? Number(word)) * DAYS[unit])), today];
  }
  const month = findMonth(asked) ?? findMonth(asked.replace(/\b(january|february|march|april|june|july|august|september|october|november|december)\b(?!,? (?:of )?\d)/i, (name) => `${name} ${year}`));
  if (month) return /\bsince\b/i.test(asked) ? [month[0], today] : month[0] > today ? [`${year - 1}${month[0].slice(4)}`, `${year - 1}${month[1].slice(4)}`] : [month[0], until(month[1])];
  if (/\btoday\b/i.test(asked)) return [today, today];
  if (/\byesterday\b/i.test(asked)) return [addDays(today, -1), today];
  if (/\bthis week\b/i.test(asked)) return [addDays(today, -7), today];
  if (/\bthis month\b/i.test(asked)) return [`${today.slice(0, 8)}01`, today];
  if (/\b(?:this year|year[- ]to[- ]date|ytd)\b/i.test(asked)) return [`${year}-01-01`, today];
  const years = [...asked.matchAll(/(?<!\d)((?:19|20)\d{2})(?!\d)/g)].map(([, value]) => Number(value));
  if (years.length) {
    const [low, high] = [Math.min(...years), Math.max(...years)];
    return /\bsince\b/i.test(asked) ? [`${low}-01-01`, today] : [`${low}-01-01`, until(`${high}-12-31`)];
  }
  return null;
}
