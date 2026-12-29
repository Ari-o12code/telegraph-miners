import { DAYS, DAY_MS, addDays, findDates, findMonth, latestYear, longDate, weekday } from "../../lib/dates.js";
import { badInput, notCovered, unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";
import { both, inWords, one } from "../forecast/sky.js";
import { placeIn } from "../forecast/where.js";

const ARCHIVE = "archive-api.open-meteo.com";
const RECENT = "api.open-meteo.com";
const ARCHIVED_FORECASTS = "historical-forecast-api.open-meteo.com";
const FIELDS = ["temperature_2m_max", "temperature_2m_min", "precipitation_sum", "weather_code", "wind_gusts_10m_max"];
const FIRST = "1940-01-01";
const ARCHIVED_FROM = "2022-01-01";
const LONGEST_DAYS = 31;
export const waits = { pauses: [1500, 4000, 8000, 12_000] };

// The day or days asked about, oldest first.
export function readDays(text, now) {
  const today = new Date(now).toISOString().slice(0, 10);
  const plain = text.toLowerCase().replace(/\byesterday\b/g, addDays(today, -1)).replace(/\b(\d{1,3}) days? ago\b/g, (_, back) => addDays(today, -Number(back))).replace(/\b(?:a|one) week ago\b/g, addDays(today, -7))
    .replace(/\blast week\b/g, () => { const monday = addDays(today, -((weekday(today) + 6) % 7) - 7); return `${monday} to ${addDays(monday, 6)}`; })
    .replace(new RegExp(`\\b(?:last|on|this past) (${DAYS.join("|")})\\b`, "g"), (_, name) => addDays(today, -((weekday(today) - DAYS.indexOf(name) + 7) % 7 || 7)));
  let { dates, wrong } = findDates(plain, latestYear(today));
  // "Monday, 14 July 2025" names its day twice.
  if (dates.length > 1) dates = findDates(text, latestYear(today)).dates.length > 0 ? findDates(text, latestYear(today)).dates : dates;
  if (dates.length === 0) dates = findMonth(plain) ?? [];
  if (dates.length === 0) throw badInput(wrong ? "That date doesn't exist." : "date must be a past day, for example 2025-07-14.");
  const [first, last] = [dates.reduce((a, b) => (a < b ? a : b)), dates.reduce((a, b) => (a > b ? a : b))];
  if (first >= today) throw notCovered(`${longDate(first)} isn't over yet, so there is no record of it.`);
  if (first < FIRST) throw notCovered("The record starts in 1940.");
  const end = last >= today ? addDays(today, -1) : last;
  return { first, last: Date.parse(end) - Date.parse(first) >= LONGEST_DAYS * DAY_MS ? first : end };
}

async function read(host, path, place, { first, last }) {
  const url = `https://${host}${path}?latitude=${place.lat}&longitude=${place.lon}&start_date=${first}&end_date=${last}&daily=${FIELDS.join(",")}&timezone=auto`;
  const { data } = await fetchJson(url, { hosts: [host], name: "Open-Meteo", cf: edgeCache(3600), timeoutMs: 6000 });
  const daily = data?.daily;
  if (!Array.isArray(daily?.time) || !Number.isFinite(daily.temperature_2m_max?.[0]) || !Number.isFinite(daily.temperature_2m_min?.[0])) throw unavailable("Open-Meteo has no figures for that day yet. Try again later.");
  return daily;
}

export async function record({ location, date, question = "" }, now = Date.now()) {
  const place = placeIn(location);
  let days;
  try {
    days = readDays(date, now);
  } catch (error) {
    if (error.code !== "bad_input" || !question) throw error;
    days = readDays(question, now);
  }
  // The long record runs a few days behind, so the newest days come from the weather models' own analysis.
  const sources = [[ARCHIVE, "/v1/archive"], now - Date.parse(days.first) > 60 * DAY_MS ? [ARCHIVED_FORECASTS, "/v1/forecast"] : [RECENT, "/v1/forecast"]];
  const old = now - Date.parse(days.last) > 7 * DAY_MS;
  const [main, other] = old ? sources : [...sources].reverse();
  const reaches = other[0] !== ARCHIVED_FORECASTS || days.first >= ARCHIVED_FROM;
  const once = () => read(...main, place, days).catch((error) => { if (!reaches) throw error; return read(...other, place, days); });
  const daily = await whenFree(once, waits.pauses);
  const usable = (name) => (daily[name] ?? []).filter(Number.isFinite);
  const high = one(Math.max(...usable("temperature_2m_max")));
  const low = one(Math.min(...usable("temperature_2m_min")));
  const wet = usable("precipitation_sum");
  const rain = wet.length > 0 ? one(wet.reduce((sum, value) => sum + value, 0)) : null;
  const codes = usable("weather_code");
  const condition = codes.length > 0 ? inWords(Math.max(...codes)) : null;
  const gusts = usable("wind_gusts_10m_max");
  const when = days.first === days.last ? longDate(days.first) : `${longDate(days.first)} to ${longDate(days.last)}`;
  return {
    location: place.label, date: days.first, ...(days.first === days.last ? {} : { end_date: days.last }), temp_max_c: high, temp_min_c: low, precipitation_mm: rain, condition,
    peak_gust_kmh: gusts.length > 0 ? Math.round(Math.max(...gusts)) : null, latitude: place.lat, longitude: place.lon, source: "Open-Meteo weather record",
    answer: `In ${place.label} on ${when}, the high was ${both(high)} and the low was ${both(low)}${rain === null ? "" : `, with ${rain} mm of precipitation`}${condition ? `. Conditions: ${condition}` : ""}. Source: Open-Meteo's weather record.`,
  };
}
