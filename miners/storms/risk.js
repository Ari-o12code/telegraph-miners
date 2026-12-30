import { edgeCache, fetchJson } from "../../lib/upstream.js";
import { during, total } from "../forecast/outlook.js";
import { inWords, one } from "../forecast/sky.js";

const ALERTS = "api.weather.gov";
const STORMY = /storm|tornado|hurricane|typhoon|cyclone|wind|flood|blizzard|snow squall|hail|surge/i;
const SEVERITY = { Extreme: 0.95, Severe: 0.8, Moderate: 0.5, Minor: 0.3 };
const DAY = 24;

// Read a value off a line drawn through [measure, risk] points.
export function along(points, value) {
  if (value <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i += 1) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    if (value <= x1) return y0 + ((value - x0) / (x1 - x0)) * (y1 - y0);
  }
  return points.at(-1)[1];
}
// Gusts by the Beaufort scale: 62 km/h is a gale, 89 a storm, 118 hurricane force.
const GUST = [[20, 0.02], [40, 0.12], [62, 0.4], [89, 0.7], [118, 0.95], [150, 1]];
const RAIN = [[0, 0], [10, 0.1], [30, 0.35], [50, 0.5], [100, 0.8], [200, 1]];
const THUNDER = { 95: 0.35, 96: 0.5, 99: 0.6 };
const SNOW = { 75: 0.45, 86: 0.45, 67: 0.5 };

export const grade = (score) => (score >= 0.75 ? "severe" : score >= 0.5 ? "high" : score >= 0.25 ? "moderate" : "low");

function wettestDay(rows) {
  let most = 0;
  for (let i = 0; i === 0 || i + DAY <= rows.length; i += 1) most = Math.max(most, total(rows.slice(i, i + DAY), "rain"));
  return most;
}

// Warnings in force from the US National Weather Service. Other countries have none here.
async function warnings({ lat, lon, label }) {
  if (!/United States$/.test(label)) return null;
  try {
    const { data } = await fetchJson(`https://${ALERTS}/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`, { hosts: [ALERTS], name: "The US National Weather Service", headers: { accept: "application/geo+json" }, cf: edgeCache(180), timeoutMs: 6000 });
    if (!Array.isArray(data?.features)) return null;
    return data.features.map(({ properties }) => properties).filter((alert) => alert?.status === "Actual" && STORMY.test(alert.event ?? "")).map(({ event, severity }) => ({ event: String(event).slice(0, 60), severity }));
  } catch {
    return null;
  }
}

export async function stormRisk(params, now = Date.now()) {
  const { place, window, inside } = await during(params, now);
  const alerts = await warnings(place);
  const peak = Math.max(...inside.map(({ gust }) => gust).filter(Number.isFinite), 0);
  const rain = total(inside, "rain");
  const thunder = Math.max(...inside.map(({ code }) => THUNDER[code] ?? 0));
  const snow = Math.max(...inside.map(({ code }) => SNOW[code] ?? 0));
  const parts = [along(GUST, peak), along(RAIN, wettestDay(inside)), thunder, snow, ...(alerts ?? []).map(({ severity }) => SEVERITY[severity] ?? 0.3)].sort((a, b) => b - a);
  // The worst hazard sets the score, and the next one adds a little.
  const score = Math.round(Math.min(1, parts[0] + 0.15 * parts[1]) * 100) / 100;
  const level = grade(score);
  const names = [...new Set((alerts ?? []).map(({ event }) => event))];
  const hazards = [
    peak >= 62 ? `gale-force gusts` : peak >= 40 ? "strong gusts" : null,
    thunder ? inWords(Math.max(...inside.map(({ code }) => code))) : null,
    wettestDay(inside) >= 30 ? "heavy rain" : null,
    snow ? "heavy snow or ice" : null,
  ].filter(Boolean);
  return {
    location: place.label, risk_score: score, risk_level: level, peak_gust_kmh: one(peak), precipitation_mm: one(rain), window: window.label,
    thunderstorms_expected: thunder > 0, official_alerts: alerts === null ? null : names, latitude: place.lat, longitude: place.lon,
    source: alerts === null ? "Open-Meteo" : "Open-Meteo; US National Weather Service",
    answer: `Storm risk for ${place.label} is ${level} (${score} out of 1) for ${window.label}. The strongest gust forecast is ${one(peak)} km/h (a gale starts at 62), total precipitation is ${one(rain)} mm, and ${thunder ? "thunderstorms are" : "no thunderstorm is"} forecast. ${hazards.length > 0 ? `Expected: ${hazards.join(", ")}.` : "No storm is expected."}${alerts === null ? "" : names.length > 0 ? ` In force from the US National Weather Service: ${names.join(", ")}.` : " The US National Weather Service has no storm warning in force there."}${alerts === null ? " For official warnings, check the national weather service." : ""} Source: Open-Meteo's hourly forecast (open-meteo.com), read ${new Date(now).toISOString().slice(0, 16).replace("T", " ")} UTC.`,
  };
}
