import { POLLUTANTS, WHO, levelOf } from "./index-table.js";

const HOUR_MS = 3_600_000;
const one = (value) => Math.round(value * 10) / 10;
const cap = (text) => text.replace(/^./, (letter) => letter.toUpperCase());
const clock = (time) => new Date(time).toISOString().slice(11, 16);
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const DAY = (time) => new Date(time).toUTCString().slice(5, 16).replace(/^0/, "");

const HOURS = /\b([01]?\d|2[0-3])[:.]([0-5]\d)\s*(am|pm)?\b|\b(1[0-2]|[1-9])\s*(am|pm)\b|\b([01]\d|2[0-3])\s*(?:h|hrs|hours|z|utc|gmt)\b(?!\s*(?:average|mean|ahead))|\b(noon|midday|midnight)\b/gi;
// The hours of the day that a question names, and the text without them.
export function hoursIn(text) {
  const hours = [];
  const rest = text.replace(/\d{4}-\d\d-\d\dT(\d\d):\d\dZ?/g, (whole, hour) => { hours.push(Number(hour)); return whole.slice(0, 10); }).replace(HOURS, (whole, h, m, half, h2, half2, h3, word) => {
    const said = half ?? half2;
    const base = Number(h ?? h2 ?? h3 ?? (/midnight/i.test(word ?? "") ? 0 : 12));
    hours.push(said ? (base % 12) + (/pm/i.test(said) ? 12 : 0) : base);
    return " ";
  }).replace(/\b(?:at|and|,)\s*(?=(?:and|,|utc|gmt|local|$))/gi, " ").replace(/\b(?:utc|gmt)\b/gi, " ");
  return { hours: [...new Set(hours)], rest, utc: /\b(?:utc|gmt)\b|\d\dz\b|:\d\dZ/i.test(text) };
}

// Readings at each named hour of the day asked about.
export function atHours({ place, inside, offsetMs }, text, key, { hours, utc }) {
  const wanted = hours.map((hour) => inside.find((row) => new Date(row.at - (utc ? offsetMs : 0)).getUTCHours() === hour)).filter((row) => row && Number.isFinite(row[key ?? "us_aqi"]));
  if (!wanted.length) return null;
  const name = key ? POLLUTANTS[key].name : "US AQI";
  const unit = key ? " µg/m³" : "";
  const shown = wanted.map((row) => ({ time: `${clock(row.at - (utc ? offsetMs : 0))}${utc ? " UTC" : ""}`, value: key ? one(row[key]) : Math.round(row.us_aqi), aqi: Math.round(row.us_aqi) }));
  const [top, low] = [Math.max(...shown.map(({ value }) => value)), Math.min(...shown.map(({ value }) => value))];
  const [first, last] = [shown[0], shown.at(-1)];
  const trend = shown.length > 1 ? top === low ? " It was the same each time." : ` It ${last.value > first.value ? "rose" : last.value < first.value ? "fell" : "ended level"} by ${one(Math.abs(last.value - first.value))}${unit} from the first to the last, with the highest at ${shown.find(({ value }) => value === top).time}.` : "";
  const average = key && shown.length > 1 ? ` The average of these hours is ${one(mean(shown.map(({ value }) => value)))}${unit}.` : "";
  const worst = [...wanted].sort((a, b) => b.us_aqi - a.us_aqi)[0];
  return { readings: shown, say: `${cap(name)} in ${place.label} on ${DAY(wanted[0].at - (utc ? offsetMs : 0))} was ${shown.map(({ time, value }) => `${value}${unit} at ${time}${utc ? "" : " local time"}`).join(", ")}.${trend}${average} The US AQI then was ${shown.length > 1 ? "at most " : ""}${Math.min(500, Math.round(worst.us_aqi))}, ${levelOf(worst.us_aqi).category}.` };
}

// The pollutant figure itself first, when that is what the question asks for.
export function focused({ place, inside, when, live, ahead, day }, text, key) {
  const rows = (live ? day : inside).filter((row) => Number.isFinite(row[key]));
  if (!rows.length) return null;
  const name = POLLUTANTS[key].name;
  const values = rows.map((row) => row[key]);
  const over = text.match(/\b(?:above|over|exceed\w*|more than|higher than|below|under)\s+(\d+(?:\.\d+)?)\s*(?:µg|μg|ug|mcg)/i);
  const counting = /\bhow many (hours|days)\b/i.exec(text);
  const limit = over ? Number(over[1]) : /\bwho\b[^?]{0,20}\b(?:limit|guideline|standard)/i.test(text) ? WHO[key][0] : null;
  if (counting && limit !== null) {
    const days = Object.groupBy ? Object.groupBy(rows, (row) => new Date(row.at).toISOString().slice(0, 10)) : rows.reduce((all, row) => { (all[new Date(row.at).toISOString().slice(0, 10)] ??= []).push(row); return all; }, {});
    const byDay = Object.values(days).map((list) => mean(list.map((row) => row[key])));
    const hit = /^d/i.test(counting[1]) ? byDay.filter((value) => value > limit).length : values.filter((value) => value > limit).length;
    return `${cap(name)} in ${place.label} was above ${limit} µg/m³ in ${hit} of ${/^d/i.test(counting[1]) ? `${byDay.length} days` : `${values.length} hours`} for ${live ? "the past 24 hours" : when}. `;
  }
  const average = one(mean(values));
  const top = rows.reduce((best, row) => (row[key] > best[key] ? row : best));
  const least = rows.reduce((best, row) => (row[key] < best[key] ? row : best));
  const dated = rows.length > 24;
  const moment = (row) => `${dated ? `${DAY(row.at)}, ` : ""}${clock(row.at)} local time`;
  if (live && !/\b(?:average|mean|past 24|last 24|peak|highest|maximum|lowest|minimum|cleanest)\b/i.test(text)) return `${cap(name)} in ${place.label} is ${one(rows.at(-1)[key])} µg/m³ now, and averaged ${average} over the past 24 hours. `;
  const peak = `highest at ${one(top[key])} µg/m³ (${moment(top)}) and lowest at ${one(least[key])} (${moment(least)})`;
  return `${cap(name)} in ${place.label} ${ahead ? "is forecast to average" : "averaged"} ${average} µg/m³ for ${live ? "the past 24 hours" : when}, ${peak}. `;
}
