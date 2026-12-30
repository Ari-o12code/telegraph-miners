import { badInput, notCovered } from "../../lib/errors.js";
import { addDays, findDates, latestYear } from "../../lib/dates.js";
import { local } from "./clock.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const HOME = { CAISO: "America/Los_Angeles", ERCOT: "America/Chicago", SPP: "America/Chicago", MISO: "Etc/GMT+5", NYISO: "America/New_York", "ISO-NE": "America/New_York", EPEX: "Europe/Berlin" };
const ZONES = [
  [/\b(?:UTC|GMT|Zulu)\b/i, "UTC"], [/\b[Pp]acific\b|\bP[SD]T\b|(?:\d|[AaPp]\.?[Mm]\.?)\s*\(?PT\b/, "America/Los_Angeles"], [/\beastern\b|\bE[SD]T\b|(?:\d|[AaPp]\.?[Mm]\.?)\s*\(?ET\b/i, "America/New_York"],
  [/\bcentral european\b|\bCES?T\b/i, "Europe/Berlin"], [/\bcentral (?:standard |daylight |prevailing )?time\b(?<!european time)|\bC[SD]T\b|(?:\d|[AaPp]\.?[Mm]\.?)\s*\(?C(?:T|entral)\b(?! european)/i, "America/Chicago"],
];
export const ISO = /(\d{4}-\d{2}-\d{2})(?:[T ]+(\d{1,2})(?::?(\d{2})(?::?\d{2}(?:\.\d+)?)?)?\s*(Z\b|UTC\b|GMT\b|[+-]\d{2}:?\d{2}\b)?)?/i;
const ENDING = /\b(?:(?:[Hh]our|[Ii]nterval)[- ]?[Ee]nd(?:ing|s|ed)?(?: at)?\s*|HE[- ]?(?=\d))(.{0,40})/;

const pad = (number) => String(number).padStart(2, "0");
export const dayIn = (time, zone) => { const { day } = local(time, zone); return `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`; };
const real = (day) => { const date = new Date(`${day}T00:00:00Z`); return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day); };

// The moment a wall clock shows this day and hour in a zone.
export function at(day, hour, zone) {
  const wall = Date.parse(`${day}T00:00:00Z`) + hour * HOUR;
  const guess = wall - local(wall, zone).offset;
  return wall - local(guess, zone).offset;
}

// The first clock time in plain text, as an hour of the day.
export function clockIn(text) {
  const spoken = text.match(/\b(1[0-2]|0?[1-9])(?::[0-5]\d)?\s*([ap])\.?m\b/i);
  if (spoken) return (Number(spoken[1]) % 12) + (spoken[2].toLowerCase() === "p" ? 12 : 0);
  const plain = text.match(/\b([01]?\d|2[0-4]):[0-5]\d\b/) ?? text.match(/\b([01]?\d|2[0-4]) ?(?:h|hrs|hours|o'clock)\b/i) ?? text.match(/\bhour (?:beginning |starting )?(?:at )?([01]?\d|2[0-3])\b(?![-/])/i);
  if (plain) return Number(plain[1]);
  return /\bnoon\b|\bmidday\b/i.test(text) ? 12 : /\bmidnight\b/i.test(text) ? 0 : null;
}

export const zoneIn = (text) => ZONES.find(([pattern]) => pattern.test(text))?.[1] ?? null;
const endOf = (text) => {
  const [, after] = text.match(ENDING) ?? [];
  if (after === undefined) return null;
  const number = after.match(/^0?(\d{1,2})(?!\d|[:/-]\d|\s*[ap]\.?m)/i)?.[1];
  const clock = number ? Number(number) : clockIn(after.replace(/^\d{4}-\d{2}-\d{2}[T ]/, "").replace(/^(\d{2}:\d{2})(?::\d{2})?Z?/, "$1 "));
  return clock !== null && clock <= 25 ? clock : null;
};

// The hour asked for, from the time field and then the question. A bare clock time is UTC, and words are the market's own time.
export function readHour(given, question, market, now) {
  const field = (given ?? "").replace(/\b(\d{4})(\d{2})(\d{2})(?=T\d)/, "$1-$2-$3");
  const asked = question ?? "";
  const home = HOME[market] ?? "UTC";
  const ending = endOf(field) ?? endOf(asked);
  const [, day, hour, minute, offset] = field.match(ISO) ?? (field ? [] : asked.match(ISO) ?? []);
  let time;
  let zone;
  if (day && !real(day)) throw badInput("interval_start is not a real date and time.");
  if (day && hour) {
    // The question's own clock says which zone the field's time is in. Hours named by their end are the market's.
    const ended = ending !== null && [ending % 24, ending - 1].includes(Number(hour));
    const named = zoneIn(field) ?? (ended || clockIn(asked) === Number(hour) ? zoneIn(asked) ?? (ended ? home : null) : null);
    zone = offset || !named ? "UTC" : named;
    const signed = /^[+-]/.test(offset ?? "") ? offset.replace(/^([+-]\d{2})(\d{2})$/, "$1:$2") : null;
    time = signed ? Date.parse(`${day}T${pad(hour)}:${minute ?? "00"}:00${signed}`) : at(day, Number(hour), zone);
  } else {
    zone = zoneIn(field) ?? zoneIn(asked) ?? home;
    const today = dayIn(now, zone);
    const read = (text) => {
      const found = findDates(text, latestYear(addDays(today, 1)));
      if (found.wrong && found.dates.length === 0) throw badInput("interval_start is not a real date and time.");
      return found.dates[0] ?? (/\byesterday\b/i.test(text) ? addDays(today, -1) : /\btomorrow\b/i.test(text) ? addDays(today, 1) : /\b(?:today|tonight|this (?:morning|afternoon|evening))\b/i.test(text) ? today : null);
    };
    const date = day ?? read(field) ?? read(asked);
    const clock = clockIn(field) ?? clockIn(asked);
    if (!date && clock === null && ending === null) {
      if (field && !/\b(?:now|current(?:ly)?|latest|live|present|real[- ]?time)\b/i.test(`${field} ${asked}`)) throw badInput("interval_start must be a date and hour, for example 2026-12-28T18:00:00Z.");
      time = now;
    }
    else time = at(date ?? today, ending !== null ? ending - 1 : clock ?? 0, zone);
    if (Number.isNaN(time)) throw badInput("interval_start is not a real date and time.");
    if (time > now + 2 * DAY) throw notCovered("Day-ahead prices are published only for today and tomorrow.");
    return { hour: Math.floor(time / HOUR) * HOUR, zone };
  }
  if (Number.isNaN(time)) throw badInput("interval_start is not a real date and time.");
  // An hour named by its end starts one hour before, unless the field already holds the start.
  if (ending !== null && [zone, home, "UTC"].some((each) => local(time, each).clock === ending % 24)) time -= HOUR;
  if (time > now + 2 * DAY) throw notCovered("Day-ahead prices are published only for today and tomorrow.");
  return { hour: Math.floor(time / HOUR) * HOUR, zone, assumedUtc: !offset && zone === "UTC" && !zoneIn(field) };
}
