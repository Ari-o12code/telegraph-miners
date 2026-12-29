// Calendar dates in plain text, as YYYY-MM-DD.
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?";
const YEAR = "((?:19|20)\\d{2})";
export const DAY_MS = 86_400_000;
export const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

const HOLIDAYS = { "christmas eve": "dec 24", christmas: "dec 25", "boxing": "dec 26", "new years eve": "dec 31", "new years": "jan 1", halloween: "oct 31", "valentines": "feb 14" };
const HOLIDAY = /\b(christmas eve|christmas day|christmas|boxing day|new year['’]?s eve|new year['’]?s day|halloween|valentine['’]?s day)(?:,? (?:of |in )?((?:19|20)\d{2}))?\b/g;
const month = (word) => MONTHS.indexOf(word.slice(0, 3)) + 1;
export const addDays = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
export const weekday = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();
export const longDate = (iso) => `${DAYS[weekday(iso)].slice(0, 3).replace(/^./, (letter) => letter.toUpperCase())} ${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1].replace(/^./, (letter) => letter.toUpperCase())} ${iso.slice(0, 4)}`;

function real(year, monthNumber, day) {
  const iso = `${year}-${String(monthNumber).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : iso;
}

// Every date in the text, in the order written. A date with no year takes the one that yearFor(month, day) gives.
// "wrong" is true when something looks like a date but no such day exists.
export function findDates(input, yearFor) {
  let text = ` ${input.toLowerCase()} `.replace(HOLIDAY, (_, name, year) => ` ${HOLIDAYS[name.replace(/['’]/g, "").replace(/ day$/, "")] ?? ""}${year ? `, ${year}` : ""} `);
  const found = [];
  let wrong = false;
  const take = (pattern, read) => {
    text = text.replace(new RegExp(pattern, "g"), (...parts) => {
      const iso = read(parts);
      if (iso) found.push([parts.at(-2), iso]);
      else wrong = true;
      return " ".repeat(parts[0].length);
    });
  };
  take(`\\b${YEAR}[-/.](\\d{1,2})[-/.](\\d{1,2})(?!\\d)`, ([, y, m, d]) => real(y, m, d));
  take(`\\b${YEAR}(0[1-9]|1[0-2])([0-3]\\d)\\b`, ([, y, m, d]) => real(y, m, d));
  take(`\\b${MONTH} ${DAY},? ${YEAR}\\b`, ([, m, d, y]) => real(y, month(m), d));
  take(`\\b${DAY}[ -](?:of )?${MONTH},?[ -]${YEAR}\\b`, ([, d, m, y]) => real(y, month(m), d));
  take(`\\b(\\d{1,2})[/.](\\d{1,2})[/.]${YEAR}\\b`, ([, a, b, y]) => (Number(a) > 12 ? real(y, b, a) : real(y, a, b)));
  take(`\\b${MONTH} ${DAY}\\b(?! ?(?:%|degrees|°))`, ([, m, d]) => real(yearFor(month(m), Number(d)), month(m), d));
  take(`\\b${DAY} (?:of )?${MONTH}(?![a-z])`, ([, d, m]) => real(yearFor(month(m), Number(d)), month(m), d));
  return { dates: found.sort((a, b) => a[0] - b[0]).map(([, iso]) => iso), wrong, rest: text };
}

// The year that puts a month and day on or before today, or on or after it.
export const latestYear = (today) => (m, d) => Number(today.slice(0, 4)) - (today.slice(5) < `${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` ? 1 : 0);
export const nextYear = (today) => (m, d) => Number(today.slice(0, 4)) + (today.slice(5) > `${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` ? 1 : 0);

// A whole month, as its first and last day.
export function findMonth(text) {
  const [, name, year] = text.toLowerCase().match(new RegExp(`\\b${MONTH},? (?:of )?${YEAR}\\b`)) ?? [];
  if (!name) return null;
  const first = real(Number(year), month(name), 1);
  return [first, addDays(first, new Date(Date.UTC(Number(year), month(name), 0)).getUTCDate() - 1)];
}
