import { DAYS, DAY_MS, addDays, findDates, findMonth, latestYear, longDate, weekday } from "../../lib/dates.js";
import { badInput, notCovered, unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";
import { both, inWords, one } from "../forecast/sky.js";
import { placeIn } from "../forecast/where.js";
import { readClaim } from "./claim.js";
import { asksForStation, stationRecord } from "./stations.js";
import { judge } from "./verdict.js";

const ARCHIVE = "archive-api.open-meteo.com";
const RECENT = "api.open-meteo.com";
const ARCHIVED_FORECASTS = "historical-forecast-api.open-meteo.com";
const FIELDS = ["temperature_2m_max", "temperature_2m_min", "temperature_2m_mean", "precipitation_sum", "weather_code", "wind_gusts_10m_max", "wind_speed_10m_max"];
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
  const wantsStation = asksForStation(question, place);
  const [daily, station] = await Promise.all([whenFree(once, waits.pauses), wantsStation ? stationRecord(question, place, days).catch(() => null) : null]);
  const usable = (name) => (daily[name] ?? []).filter(Number.isFinite);
  const top = (name) => (usable(name).length > 0 ? Math.max(...usable(name)) : null);
  const sum = (values) => values.reduce((all, value) => all + value, 0);
  const wet = usable("precipitation_sum");
  const means = usable("temperature_2m_mean");
  const seen = {
    high: one(station?.high ?? top("temperature_2m_max")), low: one(station?.low ?? Math.min(...usable("temperature_2m_min"))), mean: means.length > 0 ? sum(means) / means.length : null,
    rain: station ? station.rain : wet.length > 0 ? one(sum(wet)) : null, gust: top("wind_gusts_10m_max"), wind: top("wind_speed_10m_max"),
  };
  const code = top("weather_code");
  const condition = code === null ? null : inWords(code);
  const when = days.first === days.last ? longDate(days.first) : `${longDate(days.first)} to ${longDate(days.last)}`;
  const where = station ? `the ${station.name} station (${station.id})` : place.label;
  const source = station ? "NOAA daily station summaries" : "Open-Meteo weather record";
  const claim = readClaim(question);
  const verdict = claim && judge(claim, seen);
  const spread = days.first === days.last ? "" : " over those days";
  const blown = /\b(?:wind\w*|gust\w*|breez\w*|blow\w*)\b/i.test(question) && Number.isFinite(seen.wind) ? `. The strongest wind was ${one(seen.wind)} km/h${Number.isFinite(seen.gust) ? `, with gusts to ${one(seen.gust)} km/h` : ""}` : "";
  const figures = `the high was ${both(seen.high)} and the low was ${both(seen.low)}${seen.rain === null ? "" : `, with ${seen.rain} mm of precipitation`}${spread}${blown}${condition ? `. Conditions: ${condition}` : ""}`;
  const credit = station ? "Sources: NOAA daily summaries, and Open-Meteo's weather record for conditions and wind." : "Source: Open-Meteo's weather record.";
  const missing = wantsStation && !station ? " NOAA had no station figures for that day, so these are from a weather record on a grid." : "";
  const lead = verdict && (verdict.verified === null ? `Forecast against record at ${where} on ${when}` : `${verdict.verified ? "Yes, the forecast verified" : verdict.partly && /\bpart(?:ly|ial)/i.test(question) ? "The forecast partly verified" : "No, the forecast did not verify"} at ${where} on ${when}`);
  return {
    location: place.label, date: days.first, ...(days.first === days.last ? {} : { end_date: days.last }), temp_max_c: seen.high, temp_min_c: seen.low, precipitation_mm: seen.rain, condition,
    ...(verdict ? { forecast_verified: verdict.verified, forecast: Object.fromEntries(Object.entries({ temp_max_c: claim.high, temp_min_c: claim.low, precipitation_mm: claim.rain }).filter(([, value]) => value !== undefined).map(([name, value]) => [name, one(value)])) } : {}),
    peak_gust_kmh: seen.gust === null ? null : Math.round(seen.gust), latitude: place.lat, longitude: place.lon, source, ...(station ? { station: station.id } : {}),
    answer: verdict
      ? `${lead}: ${verdict.lines.join("; ")}.${verdict.each ? ` By item: ${verdict.each}.` : ""}${verdict.rule ? ` ${verdict.rule}.` : ""}${claim.given ? " The day's figures you gave were used for the verdict." : ""} ${claim.given ? "Weather record" : "Recorded in full"}: ${figures}.${missing} ${credit}`
      : `In ${station ? `${place.label}, at ${where}` : place.label} on ${when}, ${figures}.${missing} ${credit}`,
  };
}
