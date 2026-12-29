import { longDate } from "../../lib/dates.js";
import { unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";
import { ARCHIVED_FROM, REACH_DAYS, readWindow } from "./window.js";
import { both, inWords, one } from "./sky.js";
import { placeIn } from "./where.js";

export const HOST = "api.open-meteo.com";
export const ARCHIVE = "historical-forecast-api.open-meteo.com";
export const waits = { pauses: [1500, 4000, 8000] };
const HOUR_MS = 3_600_000;
const DAYS_SHOWN = 7;
const FIELDS = ["temperature_2m", "precipitation_probability", "precipitation", "weather_code", "wind_gusts_10m", "wind_speed_10m"];

async function read(host, place, span) {
  const url = `https://${host}/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&hourly=${FIELDS.join(",")}&${span}&timezone=auto`;
  const { data } = await whenFree(() => fetchJson(url, { hosts: [host], name: "Open-Meteo", cf: edgeCache(900) }), waits.pauses);
  const { hourly, utc_offset_seconds: offset } = data ?? {};
  if (!Number.isInteger(offset) || !Array.isArray(hourly?.time) || !FIELDS.every((name) => hourly[name]?.length === hourly.time.length)) throw unavailable("Open-Meteo sent an unreadable answer. Try again shortly.");
  const rows = hourly.time.map((time, i) => ({ at: Date.parse(`${time}Z`), temp: hourly.temperature_2m[i], chance: hourly.precipitation_probability[i], rain: hourly.precipitation[i], code: hourly.weather_code[i], gust: hourly.wind_gusts_10m[i], wind: hourly.wind_speed_10m[i] }));
  return { rows, offsetMs: offset * 1000 };
}

// Every forecast hour at a place, on the place's own clock.
export const hoursAt = (place) => read(HOST, place, `forecast_days=${REACH_DAYS}`);

const iso = (time) => new Date(time).toISOString().slice(0, 10);

export async function during({ location, window_hours: windowHours, question = "" }, now = Date.now(), { past = false } = {}) {
  const place = placeIn(location);
  const { rows, offsetMs } = await hoursAt(place);
  const here = now + offsetMs;
  const window = readWindow(question || location, windowHours, here, { past, offsetMs });
  const midnight = Date.parse(`${iso(here)}T00:00:00Z`);
  let archived = false;
  if (past && window.from < midnight) {
    archived = true;
    const old = await read(ARCHIVE, place, `start_date=${iso(window.from) < ARCHIVED_FROM ? ARCHIVED_FROM : iso(window.from)}&end_date=${iso(Math.min(window.to, midnight) - HOUR_MS)}`);
    rows.unshift(...old.rows.filter(({ at }) => at < midnight));
  }
  const inside = rows.filter(({ at, temp }) => at >= window.from && at < window.to && Number.isFinite(temp));
  if (inside.length === 0) throw unavailable("Open-Meteo has no figures for that time yet. Try again shortly.");
  return { place, window, inside, archived, hours: Math.round((window.to - window.from) / HOUR_MS) };
}

const top = (rows, key) => Math.max(...rows.map((row) => row[key]).filter(Number.isFinite));
export const total = (rows, key) => rows.reduce((sum, row) => sum + (Number.isFinite(row[key]) ? row[key] : 0), 0);
const least = (rows, key) => Math.min(...rows.map((row) => row[key]));
// The figures for each day, when a forecast covers more than one.
const byDay = (rows) => Object.entries(Object.groupBy(rows, ({ at }) => iso(at)));
const known = (value) => (Number.isFinite(value) ? value : null);

export async function forecast(params, now) {
  const { place, window, inside, archived } = await during(params, now, { past: true });
  const high = one(top(inside, "temp"));
  const low = one(least(inside, "temp"));
  const chance = known(top(inside, "chance"));
  const rain = one(total(inside, "rain"));
  const gust = known(top(inside, "gust"));
  const wind = known(top(inside, "wind"));
  const condition = inWords(top(inside, "code"));
  const when = window.label;
  const each = byDay(inside);
  const daily = each.length > 1 && each.length <= DAYS_SHOWN ? ` By day: ${each.map(([day, rows]) => `${longDate(day)}, high ${one(top(rows, "temp"))}°C, low ${one(least(rows, "temp"))}°C, ${one(total(rows, "rain"))} mm`).join("; ")}.` : "";
  const strongest = [wind === null ? null : `the strongest wind is ${Math.round(wind)} km/h`, gust === null ? null : `the strongest gust is ${Math.round(gust)} km/h`].filter(Boolean).join(" and ");
  return {
    location: place.label, when, temp_max_c: high, temp_min_c: low, precipitation_probability_pct: chance, condition,
    precipitation_mm: rain, peak_gust_kmh: gust === null ? null : Math.round(gust), latitude: place.lat, longitude: place.lon, source: "Open-Meteo",
    from_local: new Date(window.from).toISOString().slice(0, 16), to_local: new Date(window.to).toISOString().slice(0, 16),
    answer: `${archived ? "Archived forecast" : "Forecast"} for ${place.label}, ${when}: high of ${both(high)}, low of ${both(low)}, ${chance === null ? "" : `${chance}% peak chance of precipitation, `}${condition}. Total precipitation is ${rain} mm${strongest ? `, and ${strongest}` : ""}.${daily} Source: Open-Meteo${archived ? "'s archive of past forecasts" : ""}.`,
  };
}
