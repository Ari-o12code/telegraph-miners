import { notCovered, unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";
import { findPlace } from "./places.js";

const HOST = "aviationweather.gov";
const FRESH_MS = 3 * 3_600_000;
export const waits = { pauses: [1500, 4000, 8000] };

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

export async function temperature({ location }) {
  const place = findPlace(location);
  let found = null;
  for (const [reach, within] of [[0.8, 60], [2.5, 250]]) {
    const best = nearest(place, await whenFree(() => stations(place, reach), waits.pauses));
    if (best && best.km <= within) { found = best; break; }
  }
  if (!found) throw notCovered(`No weather station within 250 km of ${place.label} has reported in the last three hours.`);
  const at = new Date(found.obsTime * 1000).toISOString();
  const f = Math.round((found.temp * 1.8 + 32) * 10) / 10;
  const station = String(found.name ?? "").split(",")[0].replace(/[^\p{L}\p{N} ./'()-]/gu, "").slice(0, 60);
  const km = Math.round(found.km);
  return {
    location: place.label, temperature_c: found.temp, temperature_f: f, station: found.icaoId, station_name: station, distance_km: km, observed_at: at,
    latitude: place.lat, longitude: place.lon, source: "US National Weather Service, Aviation Weather Center",
    answer: `It is ${found.temp}°C (${f}°F) ${/^-?\d/.test(place.label) ? "at" : "in"} ${place.label}. That was measured at ${at.slice(11, 16)} UTC on ${at.slice(0, 10)} at the ${station} weather station (${found.icaoId}), ${km < 1 ? "under 1" : km} km away.`,
  };
}
