import { unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";
import { REACH_DAYS, readWindow } from "./window.js";
import { both, inWords, one } from "./sky.js";
import { placeIn } from "./where.js";

export const HOST = "api.open-meteo.com";
export const waits = { pauses: [1500, 4000, 8000] };
const HOUR_MS = 3_600_000;
const FIELDS = ["temperature_2m", "precipitation_probability", "precipitation", "weather_code", "wind_gusts_10m"];

// Every forecast hour at a place, on the place's own clock.
export async function hoursAt(place) {
  const url = `https://${HOST}/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&hourly=${FIELDS.join(",")}&forecast_days=${REACH_DAYS}&timezone=auto`;
  const { data } = await whenFree(() => fetchJson(url, { hosts: [HOST], name: "Open-Meteo", cf: edgeCache(900) }), waits.pauses);
  const { hourly, utc_offset_seconds: offset } = data ?? {};
  if (!Number.isInteger(offset) || !Array.isArray(hourly?.time) || !FIELDS.every((name) => hourly[name]?.length === hourly.time.length)) throw unavailable("Open-Meteo sent an unreadable answer. Try again shortly.");
  const rows = hourly.time.map((time, i) => ({ at: Date.parse(`${time}Z`), temp: hourly.temperature_2m[i], chance: hourly.precipitation_probability[i], rain: hourly.precipitation[i], code: hourly.weather_code[i], gust: hourly.wind_gusts_10m[i] }));
  return { rows, offsetMs: offset * 1000 };
}

export async function during({ location, window_hours: windowHours, question = "" }, now = Date.now()) {
  const place = placeIn(location);
  const { rows, offsetMs } = await hoursAt(place);
  const window = readWindow(question || location, windowHours, now + offsetMs);
  const inside = rows.filter(({ at, temp }) => at >= window.from && at < window.to && Number.isFinite(temp));
  if (inside.length === 0) throw unavailable("Open-Meteo has no figures for that time yet. Try again shortly.");
  return { place, window, inside, hours: Math.round((window.to - window.from) / HOUR_MS) };
}

const top = (rows, key) => Math.max(...rows.map((row) => row[key]).filter(Number.isFinite));
export const total = (rows, key) => rows.reduce((sum, row) => sum + (Number.isFinite(row[key]) ? row[key] : 0), 0);
const least = (rows, key) => Math.min(...rows.map((row) => row[key]));
const known = (value) => (Number.isFinite(value) ? value : null);

export async function forecast(params, now) {
  const { place, window, inside } = await during(params, now);
  const high = one(top(inside, "temp"));
  const low = one(least(inside, "temp"));
  const chance = known(top(inside, "chance"));
  const rain = one(total(inside, "rain"));
  const gust = known(top(inside, "gust"));
  const condition = inWords(top(inside, "code"));
  const when = window.label;
  return {
    location: place.label, when, temp_max_c: high, temp_min_c: low, precipitation_probability_pct: chance, condition,
    precipitation_mm: rain, peak_gust_kmh: gust === null ? null : Math.round(gust), latitude: place.lat, longitude: place.lon, source: "Open-Meteo",
    from_local: new Date(window.from).toISOString().slice(0, 16), to_local: new Date(window.to).toISOString().slice(0, 16),
    answer: `Forecast for ${place.label}, ${when}: high of ${both(high)}, low of ${both(low)}, ${chance === null ? "" : `${chance}% peak chance of precipitation, `}${condition}. Expected precipitation is ${rain} mm${gust === null ? "" : ` and the strongest gust is ${Math.round(gust)} km/h`}. Source: Open-Meteo.`,
  };
}
