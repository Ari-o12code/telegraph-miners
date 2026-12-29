import { notCovered, unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";
import { findPlace } from "./places.js";

const HOST = "aviationweather.gov";
const MODEL = "api.open-meteo.com";
const STATIONS = "US National Weather Service, Aviation Weather Center";
const FRESH_MS = 3 * 3_600_000;
export const waits = { pauses: [1500, 4000, 8000], extra: 3000 };

export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

const box = ({ lat, lon }, reach) => {
  const wide = Math.min(reach / Math.max(Math.cos((lat * Math.PI) / 180), 0.1), 40);
  return [Math.max(lat - reach, -90), Math.max(lon - wide, -180), Math.min(lat + reach, 90), Math.min(lon + wide, 180)].map((value) => value.toFixed(1)).join(",");
};

async function stations(place, reach) {
  const url = `https://${HOST}/api/data/metar?bbox=${box(place, reach)}&hours=3&format=json`;
  const { data } = await fetchJson(url, { hosts: [HOST], name: "The US Aviation Weather Center", cf: edgeCache(180), missing: [204, 404] });
  if (data === null) return [];
  if (!Array.isArray(data)) throw unavailable("The US Aviation Weather Center sent an unreadable answer. Try again shortly.");
  return data;
}

export function nearest(place, reports, now = Date.now()) {
  const usable = reports.filter(({ temp, obsTime, lat, lon }) => Number.isFinite(temp) && temp > -90 && temp < 60 && now - obsTime * 1000 < FRESH_MS && Number.isFinite(lat) && Number.isFinite(lon))
    .map((report) => ({ ...report, km: distanceKm(place, report) }));
  // One station can send several reports, so keep the newest from the closest.
  return usable.sort((a, b) => a.km - b.km || b.obsTime - a.obsTime)[0] ?? null;
}

async function station(place) {
  for (const [reach, within] of [[0.8, 60], [2.5, 250]]) {
    const best = nearest(place, await whenFree(() => stations(place, reach), waits.pauses));
    if (best && best.km <= within) return best;
  }
  throw notCovered(`No weather station within 250 km of ${place.label} has reported in the last three hours.`);
}

// The weather models' figure for the place itself, updated every 15 minutes.
async function current(place, now = Date.now()) {
  const url = `https://${MODEL}/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&current=temperature_2m`;
  const { data } = await fetchJson(url, { hosts: [MODEL], name: "Open-Meteo", cf: edgeCache(300) });
  const { time, temperature_2m: temp } = data?.current ?? {};
  const at = Date.parse(`${time}Z`);
  if (!Number.isFinite(temp) || temp < -90 || temp > 60 || !(Math.abs(now - at) < FRESH_MS)) throw unavailable("Open-Meteo sent an unreadable answer. Try again shortly.");
  return { temp, at: new Date(at).toISOString() };
}

const inF = (c) => Math.round((c * 1.8 + 32) * 10) / 10;
const clock = (at) => `${at.slice(11, 16)} UTC on ${at.slice(0, 10)}`;

export async function temperature({ location }) {
  const place = findPlace(location);
  const model = whenFree(() => current(place), waits.pauses.slice(0, 1));
  // The airport reading is an extra when the main figure is in, so don't wait long for it.
  const airport = Promise.race([station(place), model.then(() => new Promise((_, reject) => setTimeout(reject, waits.extra, unavailable("The airport reading is slow."))), () => new Promise(() => {}))]);
  const [here, near] = await Promise.allSettled([model, airport]);
  if (here.status === "rejected" && near.status === "rejected") throw near.reason;
  const base = { location: place.label, latitude: place.lat, longitude: place.lon };
  const at = /^-?\d/.test(place.label) ? "at" : "in";
  let measured = null;
  if (near.status === "fulfilled") {
    const found = near.value;
    const name = String(found.name ?? "").split(",")[0].replace(/[^\p{L}\p{N} ./'()-]/gu, "").slice(0, 60);
    measured = { station: found.icaoId, station_name: name, station_temperature_c: found.temp, distance_km: Math.round(found.km), station_observed_at: new Date(found.obsTime * 1000).toISOString() };
  }
  const where = measured && `at the ${measured.station_name} weather station (${measured.station}), ${measured.distance_km < 1 ? "under 1" : measured.distance_km} km away`;
  if (here.status === "rejected") {
    const temp = measured.station_temperature_c;
    return {
      ...base, temperature_c: temp, temperature_f: inF(temp), observed_at: measured.station_observed_at, ...measured, source: STATIONS,
      answer: `It is ${temp}°C (${inF(temp)}°F) ${at} ${place.label}. That was measured at ${clock(measured.station_observed_at)} ${where}.`,
    };
  }
  const { temp, at: time } = here.value;
  return {
    ...base, temperature_c: temp, temperature_f: inF(temp), observed_at: time, ...measured, source: measured ? `Open-Meteo; ${STATIONS}` : "Open-Meteo",
    answer: `It is ${temp}°C (${inF(temp)}°F) ${at} ${place.label}, by Open-Meteo's weather data for ${clock(time)}.${measured ? ` The nearest airport reading was ${measured.station_temperature_c}°C at ${clock(measured.station_observed_at)} ${where}.` : ""}`,
  };
}
