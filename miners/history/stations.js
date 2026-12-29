import { unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson } from "../../lib/upstream.js";

export const HOST = "www.ncei.noaa.gov";
const DATA = "/access/services/data/v1";
const SEARCH = "/access/services/search/v1/data";
const REACH = 0.4;
const NEAREST = 3;
const ID = /\b[A-Z]{2}[A-Z0-9]\d{8}\b/;
const options = { hosts: [HOST], name: "NOAA", cf: edgeCache(3600), timeoutMs: 8000 };

// A question that names a station, or asks for one near a town in the United States.
export const asksForStation = (question, place) => ID.test(question) || (/\b(?:noaa|ghcn|ncei|station(?!-free)|airport)/i.test(question) && !/station-free/i.test(question) && place.label.endsWith("United States"));

async function near({ lat, lon }, { first, last }) {
  const box = [lat + REACH, lon - REACH, lat - REACH, lon + REACH].map((side) => side.toFixed(3)).join(",");
  const { data } = await fetchJson(`https://${HOST}${SEARCH}?dataset=daily-summaries&bbox=${box}&startDate=${first}&endDate=${last}&dataTypes=TMAX&limit=100`, options);
  return (data?.results ?? []).flatMap(({ filePath, boundingPoints }) => {
    const id = /([A-Z]{2}[A-Z0-9]\d{8})\.csv$/.exec(filePath ?? "")?.[1];
    const [x, y] = boundingPoints?.[0]?.coordinates ?? [];
    return id && Number.isFinite(x) && Number.isFinite(y) ? [{ id, far: Math.hypot(y - lat, (x - lon) * Math.cos((lat * Math.PI) / 180)) - (id.startsWith("USW") ? REACH : 0) }] : [];
  }).sort((a, b) => a.far - b.far).slice(0, NEAREST).map(({ id }) => id);
}

const figure = (value) => (value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value));
const title = (name) => name.replace(/, ([A-Z]{2} )?[A-Z]{2}$/, "").toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

// The day's figures as a weather station wrote them down.
export async function stationRecord(question, place, days) {
  const named = ID.exec(question)?.[0];
  const ids = named ? [named] : await near(place, days);
  if (ids.length === 0) throw unavailable("NOAA lists no station there for that day.");
  const { data } = await fetchJson(`https://${HOST}${DATA}?dataset=daily-summaries&stations=${ids.join(",")}&startDate=${days.first}&endDate=${days.last}&dataTypes=TMAX,TMIN,PRCP&units=metric&format=json&includeStationName=true`, options);
  const full = (Array.isArray(data) ? data : []).filter(({ TMAX, TMIN }) => figure(TMAX) !== null && figure(TMIN) !== null);
  const measuresRain = (id) => full.some(({ STATION, PRCP }) => STATION === id && figure(PRCP) !== null);
  for (const id of ids.toSorted((a, b) => measuresRain(b) - measuresRain(a))) {
    const rows = full.filter(({ STATION }) => STATION === id);
    if (rows.length === 0) continue;
    const wet = rows.map(({ PRCP }) => figure(PRCP)).filter((value) => value !== null);
    return { id, name: title(rows[0].NAME ?? id), high: Math.max(...rows.map(({ TMAX }) => figure(TMAX))), low: Math.min(...rows.map(({ TMIN }) => figure(TMIN))), rain: wet.length > 0 ? wet.reduce((sum, value) => sum + value, 0) : null };
  }
  throw unavailable("NOAA has no figures from that station for that day.");
}
