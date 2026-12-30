import { DAYS, addDays } from "../../lib/dates.js";
import { badInput, unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";
import { findCountry } from "../../lib/countries.js";
import { readPeriod } from "../../lib/period.js";
import { placeIn } from "../forecast/where.js";
import { readWindow } from "../forecast/window.js";
import { atHours, focused, hoursIn } from "./detail.js";
import { fromGiven } from "./given.js";
import { POLLUTANTS, RANGES, WHO, european, indexFor, levelOf } from "./index-table.js";

const HOST = "air-quality-api.open-meteo.com";
export const waits = { pauses: [1500, 4000, 8000] };
const HOUR_MS = 3_600_000;
const REACH = 7;
const FIELDS = ["us_aqi", "european_aqi", ...Object.keys(POLLUTANTS), "dust"];
const PATTERNS = { pm2_5: /\bpm\s?2[.,]?5\b|\bfine (?:particles?|particulate\w*)\b/i, pm10: /\bpm\s?10\b|\bcoarse particles?\b/i, ozone: /\bozone\b|\bo3\b/i, nitrogen_dioxide: /\bno2\b|\bnitrogen dioxide\b/i, sulphur_dioxide: /\bso2\b|\bsul(?:ph|f)ur dioxide\b/i, carbon_monoxide: /\bcarbon monoxide\b|\bco\b(?=\s*(?:level|conc|is|of|reading|at|in\b|\d))/i };
const one = (value) => Math.round(value * 10) / 10;
const iso = (time) => new Date(time).toISOString().slice(0, 10);

const SUBJECT = /\b(?:u\.?s\.?|epa|european?|eu)?\s*(?:air[- ]quality(?: index)?|aqi|caqi|air pollution|pollution|pollutants?|pollutant levels?|smog|haze|particulate matter|fine particles?|particles?|pm\s?2[.,]?5|pm\s?10|ozone|nitrogen dioxide|sul(?:ph|f)ur dioxide|carbon monoxide|no2|so2|o3|n95|ffp2|masks?|air|concentrations?|unhealthy|healthy|hazardous|moderate|safe|unsafe|clean|dirty|polluted|breathe|breathing|outdoors?|outside|exercise|jog(?:ging)?|run(?:ning)?|walk(?:ing)?|cycl(?:e|ing)|children|kids|asthma\w*|readings?|current(?:ly)?|right now|now|live|real[- ]?time|latest|levels?|index|dominant|main|primary|value|category|provide|return|include|including|compare|versus|vs|which|worse|better|cleaner|than|between)\b\.?/gi;
export const strip = (text) => text.replace(SUBJECT, " ").replace(/\s+([?,.])/g, "$1").replace(/\s+/g, " ").trim();

async function read(place, span) {
  const url = `https://${HOST}/v1/air-quality?latitude=${place.lat}&longitude=${place.lon}&hourly=${FIELDS.join(",")}&${span}&timezone=auto`;
  const { data } = await whenFree(() => fetchJson(url, { hosts: [HOST], name: "Open-Meteo", cf: edgeCache(900) }), waits.pauses);
  if (!Number.isInteger(data?.utc_offset_seconds) || !Array.isArray(data.hourly?.time)) throw unavailable("Open-Meteo sent an unreadable answer. Try again shortly.");
  return { offsetMs: data.utc_offset_seconds * 1000, rows: data.hourly.time.map((time, i) => ({ at: Date.parse(`${time}Z`), ...Object.fromEntries(FIELDS.map((name) => [name, data.hourly[name]?.[i] ?? null])) })) };
}

const mean = (rows, key) => { const values = rows.map((row) => row[key]).filter(Number.isFinite); return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null; };
const peak = (rows, key) => rows.filter((row) => Number.isFinite(row[key])).reduce((best, row) => (!best || row[key] > best[key] ? row : best), null);
// The pollutant that sets the index, from each one's own reading.
function leading(row) {
  const scores = Object.entries(POLLUTANTS).filter(([key]) => Number.isFinite(row[key])).map(([key, { mass }]) => [key, indexFor(key, mass ? row[key] / mass : row[key])]);
  return scores.sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
const nameOf = (key) => (key ? POLLUTANTS[key].name : null);

const TIMED = /\b(?:yesterday|tomorrow|tonight|weekend|next|coming|forecast|will|last|past|previous|ago|mon(?:day)?|tues(?:day)?|wed(?:nesday)?|thurs(?:day)?|fri(?:day)?|satur(?:day)?|sun(?:day)?|\d{4}-\d\d-\d\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,4}|\d{1,2}(?:st|nd|rd|th)? (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)\b/i;

async function at(place, asked, now) {
  const named = hoursIn(asked);
  const text = named.hours.length ? named.rest : asked;
  const { rows, offsetMs } = await read(place, `past_days=2&forecast_days=${REACH}`);
  const here = now + offsetMs;
  const today = iso(here);
  const timed = TIMED.test(text) || /\b(?:january|february|march|april|june|july|august|september|october|november|december)\b|\b(?:in|of|during) may\b|\b20\d\d\b/i.test(text) || (named.hours.length > 0 && /\btoday\b/i.test(text));
  if (!timed) {
    const row = rows.filter((one) => one.at <= here && Number.isFinite(one.us_aqi)).at(-1);
    if (!row) throw unavailable("Open-Meteo has no air figures for that place yet. Try again shortly.");
    return { place, offsetMs, named, row, inside: [row], when: `now (${new Date(row.at).toISOString().slice(11, 16)} local time)`, date: today, live: true, day: rows.filter((one) => one.at <= here && one.at > here - 24 * HOUR_MS) };
  }
  const window = readWindow(text.replace(/\blast night\b/gi, "yesterday night").replace(/\blast (sun|mon|tues|wednes|thurs|fri|satur)day\b/gi, (_, name) => { const day = DAYS.findIndex((one) => one.startsWith(name.toLowerCase())); return addDays(today, -((new Date(here).getUTCDay() - day + 6) % 7) - 1); }), 0, here, { past: true, offsetMs });
  const back = text.match(/\b(?:last|past|previous)\s+(\d+|two|three|seven|few)?\s*(day|week|month)s?\b/i);
  if (back) { const days = back[2][0] === "w" ? 7 * (Number(back[1]) || 1) : back[2][0] === "m" ? 30 : Number(back[1]) || { two: 2, three: 3, seven: 7, few: 3 }[back[1]?.toLowerCase()] || 1; Object.assign(window, { from: Date.parse(`${addDays(today, -days)}T00:00:00Z`), to: here, label: `the past ${days === 1 ? "day" : `${days} days`}` }); }
  // "The first week of November 2026", "in March 2025", "summer months" and other whole stretches.
  const months = !back && /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:,? (?:of )?\d{4})?\b|\bq[1-4]\b|\b(?:19|20)\d\d\b/i.test(text) && !/\b\d{1,2}(?:st|nd|rd|th)?(?: of)? (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}\b(?!\d)|\d{4}-\d\d-\d\d/i.test(text) ? readPeriod(text, today) : null;
  if (months) {
    const which = text.match(/\b(first|second|third|fourth|last) week\b/i)?.[1].toLowerCase();
    const first = which ? (which === "last" ? addDays(months[1], -6) : addDays(months[0], 7 * ["first", "second", "third", "fourth"].indexOf(which))) : months[0];
    const last = which ? (addDays(first, 6) < months[1] ? addDays(first, 6) : months[1]) : months[1];
    Object.assign(window, { from: Date.parse(`${first}T00:00:00Z`), to: Math.min(here, Date.parse(`${addDays(last, 1)}T00:00:00Z`)), label: `${first} to ${last}` });
  }
  let pool = rows;
  if (window.from < rows[0].at) pool = [...(await read(place, `start_date=${iso(window.from)}&end_date=${iso(Math.min(window.to - HOUR_MS, rows[0].at - HOUR_MS))}`)).rows, ...rows];
  // A UTC day starts and ends at other local hours.
  if (named.hours.length && named.utc) { window.from += offsetMs; window.to += offsetMs; }
  const inside = pool.filter((one) => one.at >= window.from && one.at < window.to && Number.isFinite(one.us_aqi));
  if (!inside.length) throw badInput(`I have no air quality figures for ${window.label}. Forecasts reach about five days ahead, and records go back to 2022.`);
  return { place, offsetMs, named, row: peak(inside, "us_aqi"), inside, when: window.label, date: iso(window.from), live: false, ahead: window.to > here, day: inside };
}

const figures = (row) => ({ pm2_5: row.pm2_5, pm10: row.pm10, ozone: row.ozone, nitrogen_dioxide: row.nitrogen_dioxide, sulphur_dioxide: row.sulphur_dioxide, carbon_monoxide: row.carbon_monoxide });
const say = (key, value) => `${POLLUTANTS[key].name} ${one(value)} µg/m³`;

function opening(text, aqi) {
  const asked = text.match(/[^.!?\n]*\?/g)?.at(-1) ?? "";
  if (!/^\W*(?:is|are|was|will|can|should|do|does|did)\b|,\s*(?:and |so )?(?:is|can|should|will)\b/i.test(asked) || /\bor\b/i.test(asked)) return "";
  const over = asked.match(/\b(?:above|over|exceed\w*|more than|higher than)\s+(\d{1,3})\b(?!\s*(?:µg|ug|days?|hours?))/i);
  if (over) return aqi > Number(over[1]) ? "Yes. " : "No. ";
  const under = asked.match(/\b(?:below|under|less than|lower than)\s+(\d{1,3})\b(?!\s*(?:µg|ug|days?|hours?))/i);
  if (under) return aqi < Number(under[1]) ? "Yes. " : "No. ";
  const sensitive = /\b(?:asthma\w*|child(?:ren)?|kids?|baby|babies|elderly|pregnan\w*|heart|lung|copd|sensitive)\b/i.test(asked);
  if (/\b(?:mask|stay in\w*|avoid)\b/i.test(asked)) return aqi > (sensitive ? 100 : 150) ? "Yes. " : "No. ";
  if (/\b(?:unhealthy|unsafe|dangerous|bad|poor|harmful|hazardous|polluted)\b/i.test(asked)) return aqi > 100 ? "Yes. " : "No. ";
  if (/\b(?:safe|healthy|good|ok|okay|fine|clean|exercise|run|jog|walk|cycle|outside|outdoors?|play)\b/i.test(asked)) return aqi <= (sensitive ? 100 : 150) ? "Yes. " : "No. ";
  return "";
}

function report(found, text) {
  const { place, row, inside, when, live, ahead, day } = found;
  const aqi = Math.min(500, Math.round(row.us_aqi));
  const { category, advice } = levelOf(aqi);
  const main = nameOf(leading(row));
  const wanted = Object.keys(PATTERNS).filter((key) => PATTERNS[key].test(text) && Number.isFinite(row[key]));
  const listed = [...new Set([...wanted, "pm2_5", "pm10", "ozone", "nitrogen_dioxide"])].filter((key) => Number.isFinite(row[key])).slice(0, 5);
  const usual = mean(inside, "us_aqi");
  const key = wanted[0] ?? "pm2_5";
  const level = mean(day, key);
  const [limit, over] = WHO[key];
  const whose = /\bWHO\b|\bworld health\b|\bguideline/.test(text) && level !== null;
  const guide = whose ? ` The WHO guideline for ${nameOf(key)} is ${limit} µg/m³ over ${over.replace("-hour", " hours")}, and the average here${live ? " for the past 24 hours" : ""} is ${one(level)}, so it is ${level > limit ? "above" : "within"} it.` : "";
  const first = whose && /^\W*(?:is|does|do|did|has|are|was|were|will)\b/i.test(text) ? (level > limit) === /\b(?:above|over|exceed\w*|more than)\b/i.test(text) ? "Yes. " : "No. " : opening(text, aqi);
  const hourly = found.named.hours.length && !live ? atHours(found, text, wanted[0] ?? null, found.named) : null;
  if (hourly) return { location: place.label, aqi, category, dominant_pollutant: main, readings: hourly.readings, when, source: "Open-Meteo, from Copernicus CAMS", answer: `${hourly.say} These are modelled values from Copernicus by way of Open-Meteo, so a street-side monitor can differ.` };
  const own = wanted[0] && !first ? focused(found, text, wanted[0]) ?? "" : "";
  const lead = `${first}${own}The air quality index (US AQI) in ${place.label} ${live ? "is" : ahead ? "is forecast to peak at" : "peaked at"} ${aqi}${row.us_aqi > 500 ? " (the top of the scale)" : ""}, ${category}${live ? ` ${when}` : `, for ${when}`}.`;
  return {
    location: place.label, aqi, category, dominant_pollutant: main, ...Object.fromEntries(Object.entries(figures(row)).map(([key, value]) => [key, Number.isFinite(value) ? one(value) : null])), european_aqi: Number.isFinite(row.european_aqi) ? Math.round(row.european_aqi) : null,
    average_aqi: Math.min(500, Math.round(usual)), when, observed_at: new Date(row.at).toISOString().slice(0, 16), latitude: place.lat, longitude: place.lon, source: "Open-Meteo, from Copernicus CAMS",
    answer: `${lead}${live ? "" : ` The average is ${Math.min(500, Math.round(usual))}.`} ${main ? `The main pollutant is ${main}. ` : ""}Readings: ${listed.map((key) => say(key, row[key])).join(", ")}.${/\beurop|\bcaqi\b|\beaqi\b/i.test(text) && Number.isFinite(row.european_aqi) ? ` The European index is ${Math.round(row.european_aqi)}, ${european(row.european_aqi)}.` : ""}${guide} ${advice} These are modelled values from Copernicus by way of Open-Meteo, so a street-side monitor can differ.`,
  };
}

// Questions that bring their own figure: an index to explain, or a concentration to turn into one.
function given(text) {
  const { hits } = { hits: Object.keys(PATTERNS).filter((key) => PATTERNS[key].test(text)) };
  const amount = text.match(/(\d+(?:\.\d+)?)\s*(µg\/?m\S*|μg\/?m\S*|ug\/?m\S*|mcg\/?m\S*|micrograms?[^.,?]*|ppb|ppm)/i);
  if (amount && hits.length === 1) {
    const [key] = hits;
    const { name, unit, mass, period } = POLLUTANTS[key];
    let value = Number(amount[1]);
    const said = /^pp/i.test(amount[2]) ? amount[2].toLowerCase() : "µg/m³";
    if (said === "µg/m³" && mass) value /= mass;
    if (said === "ppm" && unit === "ppb") value *= 1000;
    if (said === "ppb" && unit === "ppm") value /= 1000;
    const aqi = indexFor(key, value);
    const { category, advice } = levelOf(aqi);
    const [limit, over] = WHO[key];
    const mg = said === "µg/m³" ? Number(amount[1]) : mass ? value * mass : value;
    return { location: null, aqi, category, dominant_pollutant: name, answer: `${name.replace(/^./, (letter) => letter.toUpperCase())} of ${amount[1]} ${said} gives a US AQI of ${aqi}, ${category}. That reads it as a ${period}, which is what the EPA's scale uses. The WHO guideline is ${limit} µg/m³ over ${over.replace("-hour", " hours")}, so this is ${mg > limit ? `${one(mg / limit)} times` : "within"} it. ${advice}` };
  }
  // The other way round: what concentration an index stands for.
  const wantsMass = hits.length === 1 && /\b(?:concentration|µg|μg|ug\/m|how much|equivalent|correspond\w*)\b/i.test(text) && text.match(/\b(?:aqi|index)\b[^\d?]{0,20}?(\d{1,3})\b/i);
  if (wantsMass) {
    const [key] = hits;
    const { name, unit, keep, tops, period } = POLLUTANTS[key];
    const aqi = Number(wantsMass[1]);
    const step = [50, 100, 150, 200, 300, 500].findIndex((top) => aqi <= top);
    if (step !== -1) {
      const [low, high] = [step === 0 ? 0 : tops[step - 1] + 10 ** -keep, tops[step]];
      const [from, to] = [[0, 50], [51, 100], [101, 150], [151, 200], [201, 300], [301, 500]][step];
      const value = Number((low + ((aqi - from) / (to - from)) * (high - low)).toFixed(keep));
      return { location: null, aqi, category: levelOf(aqi).category, dominant_pollutant: name, answer: `A US AQI of ${aqi} for ${name} stands for about ${value} ${unit}, as a ${period}. It is ${levelOf(aqi).category}, a band that runs from ${Number(low.toFixed(keep))} to ${high} ${unit}.` };
    }
  }
  const index = /-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+/.test(text) ? null : text.match(/\b(?:aqi|index)\b[^\d?]{0,30}?(\d{1,3})\b(?!\s*(?:µg|μg|ug|to\b|-\s*\d|days?|hours?|am|pm))|\b(\d{1,3})\s+(?:us\s+)?(?:aqi|air quality)\b/i);
  if (index) {
    const aqi = Number(index[1] ?? index[2]);
    if (aqi <= 500) { const { category, advice } = levelOf(aqi); return { location: null, aqi, category, dominant_pollutant: null, answer: `${opening(text, aqi)}An AQI of ${aqi} is ${category} on the US scale. ${advice}` }; }
  }
  return null;
}

const TOPICS = [
  [/\b(?:wild)?fires?\b|\bsmoke\b|\bdust storm|\bharmattan\b/i, "Smoke and dust raise particles far more than gases. Wildfire smoke is mostly PM2.5 and can push the AQI past 200 within hours, while it adds ozone only downwind, in sunlight. Desert dust such as the harmattan raises PM10 most, with some PM2.5. Go by the particle reading on those days."],
  [/\bnowcast\b/i, "NowCast is the EPA's way to give a current AQI from hourly data. It averages the past 12 hours and leans on the newest ones when levels are changing quickly, so it follows smoke better than a plain 24-hour average."],
  [/\b(?:european|eu|eaqi|caqi|indian?|naqi|chinese|china|uk|daqi)\b[^?]*\b(?:us|american|epa|differ\w*|compar\w*)\b|\bdiffer\w*\b[^?]*\bscales?\b/i, "Countries set their own index. The US scale runs from 0 to 500 with six bands, the European one runs from Good to Extremely poor by hourly limits, and India's and China's use looser PM2.5 steps. The same air can therefore carry different numbers, so compare concentrations in µg/m³ instead."],
  [/\bpm\s?2[.,]?5\b[^?]*\bpm\s?10\b|\bpm\s?10\b[^?]*\bpm\s?2[.,]?5\b/i, "PM2.5 is particles up to 2.5 micrometres across, mostly from burning fuel and wildfires, and it reaches deep into the lungs and the blood. PM10 is particles up to 10 micrometres and includes dust, pollen and sea salt. PM2.5 does more harm for the same weight."],
  [/\b(?:calculat\w+|comput\w+|formula|work(?:ed)? out|determin\w+)\b/i, "Each pollutant's concentration is placed between two breakpoints on the EPA's table and turned into an index by a straight line between them. The AQI is the highest of those figures, and that pollutant is called the dominant one. PM2.5 and PM10 use 24-hour averages, and ozone uses 8 hours."],
  [/\bmask|\bpurif|\bhepa\b|\bindoors?\b/i, "A fitted N95 or FFP2 mask filters fine particles, while cloth and surgical masks do little and none of them stops gases such as ozone. Indoors, shut the windows and run a HEPA cleaner sized for the room. Avoid frying, candles and smoking while the air outside is bad."],
  [/\b(?:inversion|winter|why|cause\w*|season\w*)\b/i, "Air gets worse when emissions build up faster than wind and rain clear them. In winter, cold air trapped under warm air holds smoke near the ground, and in summer, sun and heat turn traffic fumes into ozone. Wildfires, dust and crop burning add sharp peaks."],
  [/\b(?:aqi|air quality index|categor\w+|scale|levels?|bands?)\b/i, `The US air quality index has six levels: ${RANGES.map(([name, range]) => `${name} is ${range}`).join(", ")}. Above 100 it is unhealthy for sensitive people first, and above 150 for everyone.`],
];

const NAME = "\\p{Lu}[\\p{L}'.-]+(?:\\s\\p{Lu}[\\p{L}'.-]+){0,2}(?:,\\s*(?!and\\b|or\\b)\\p{Lu}[\\p{L}]+(?=\\s*(?:,?\\s+(?:and|or|vs\\.?|versus|than|to|with)\\b|[?.]|$)))?";
const NOT_PLACE = /^(?:PM|AQI|US|EPA|WHO|NO|SO|CO|O3|Is|Are|Was|Which|What|How|Compare|The|Does|Did|Has|Today|Yesterday|Air|Between|Give|Rank|Mon|Tues|Wednes|Thurs|Fri|Satur|Sun|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/;
// Two to five places side by side, by the pollutant asked about or by the index.
async function compared(text, now) {
  if (!/\b(?:compar\w*|versus|vs\.?|or|worse|worst|better|best|cleaner|cleanest|dirtier|dirtiest|than|and|rank|highest|lowest)\b/i.test(text)) return null;
  const names = [...text.replace(/\bPM\s?(?:2[.,]?5|10)\b/gi, " ").matchAll(new RegExp(`(?<![\\p{L}])${NAME}`, "gu"))].flatMap(([name]) => { const [city, rest] = name.split(/,\s*/); return !rest || findCountry(rest) ? [name.trim()] : [city, rest]; }).filter((name) => !NOT_PLACE.test(name));
  const places = [];
  for (const name of names.slice(0, 8)) { try { const place = placeIn(strip(name)); if (!places.some(({ label }) => label === place.label)) places.push(place); } catch { /* Not a place. */ } }
  if (places.length < 2) return null;
  const key = Object.keys(PATTERNS).find((one) => PATTERNS[one].test(text)) ?? null;
  const read = await Promise.all(places.slice(0, 5).map((place) => at(place, text, now)));
  const wantsMean = key || /\b(?:average|mean)\b/i.test(text);
  const rows = read.map((found) => { const { location, aqi, category, dominant_pollutant: main, average_aqi: usual, when } = report(found, ""); const over = found.live ? [found.row] : found.inside; return { location, aqi, category, main, usual, when, level: key ? mean(over, key) : null }; }).filter(({ level }) => !key || level !== null);
  if (rows.length < 2) return null;
  const score = (row) => (key ? row.level : wantsMean ? row.usual : row.aqi);
  rows.sort((a, b) => score(b) - score(a));
  const [worst, best] = [rows[0], rows.at(-1)];
  const show = (row) => `${row.location} ${key ? `${one(row.level)} µg/m³ of ${nameOf(key)}, with a US AQI of ${row.aqi}` : `a US AQI of ${row.aqi}`}, ${row.category}`;
  const asked = text.match(/[^.!?\n]*\?/g)?.at(-1) ?? "";
  const first = names.findIndex((name) => worst.location.startsWith(name.split(",")[0])) === 0;
  const cleaner = /\b(?:clean\w*|better|best|lowest|healthiest)\b/i.test(asked || text);
  const yes = rows.length === 2 && /^\W*(?:is|was|does|did|has|are)\b/i.test(asked) && /\bthan\b/i.test(asked) ? (/\b(?:worse|dirtier|higher|more polluted|more)\b/i.test(asked) === first ? "Yes. " : "No. ") : "";
  return {
    location: worst.location, aqi: worst.aqi, category: worst.category, dominant_pollutant: worst.main, compared: rows.map(({ location, aqi, category, main, level }) => ({ location, aqi, category, dominant_pollutant: main, ...(key ? { [key]: one(level) } : {}) })), when: worst.when, source: "Open-Meteo, from Copernicus CAMS",
    answer: `${yes}${score(worst) === score(best) ? "They have the same air quality" : cleaner ? `${best.location} has the ${rows.length > 2 ? "cleanest" : "cleaner"} air${key ? ` for ${nameOf(key)}` : ""}` : `${worst.location} has the ${rows.length > 2 ? "worst" : "worse"} air${key ? ` for ${nameOf(key)}` : ""}`}, for ${worst.when}: ${rows.map(show).join("; ")}.${key && best.level > 0 && worst.level / best.level >= 1.05 ? ` ${worst.location}'s is ${one(worst.level / best.level)} times ${best.location}'s.` : ""} ${worst.main === best.main ? `The main pollutant is ${worst.main} there.` : `The main pollutant is ${worst.main} in ${worst.location} and ${best.main} in ${best.location}.`} ${levelOf(worst.aqi).advice} These are modelled values from Copernicus by way of Open-Meteo.`,
  };
}

export async function airQuality({ location, question = "" }, now = Date.now()) {
  const text = question.includes(location) ? question : `${question}\n${location}`.trim();
  const own = fromGiven(text) ?? given(text);
  const bare = strip(location.length < 80 && !/\?/.test(location) ? location : text);
  // "Lagos has an AQI over 200 now, right?" is checked against the place's own reading.
  const claim = own && /\?/.test(text) && (/\b(?:now|today|currently|right now|at the moment|yesterday|last (?:night|week|month))\b/i.test(text) || TIMED.test(text)) && !/\b(?:my|our|a|the) (?:\w+ )?(?:sensor|monitor|reading|station|device|meter)\b/i.test(text);
  const there = claim ? (() => { try { return placeIn(bare); } catch { return null; } })() : null;
  if (own && !there && !/\bin [A-Z][a-z]{2}/.test(text)) return own;
  const several = await compared(text, now);
  if (several) return several;
  let place = null;
  try { place = placeIn(bare); } catch (error) {
    try { place = placeIn(strip(text)); } catch {
      const topic = TOPICS.find(([pattern]) => pattern.test(text));
      if (own) return own;
      if (topic && !/\bin [A-Z][a-z]{2}/.test(text)) return { answer: topic[1] };
      if (/\?|\b(?:how|what|why|explain|calculate|compute)\b/i.test(text) && !/\b(?:in|for|at|near) \p{Lu}/u.test(text)) return { answer: TOPICS.at(-1)[1] };
      throw error;
    }
  }
  return report(await at(place, text, now), text);
}
