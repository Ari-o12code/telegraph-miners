import { POLLUTANTS, WHO, levelOf } from "./index-table.js";
import { scaleFor, scaleName, scored } from "./scales.js";

const KINDS = { pm2_5: "pm\\s?2[.,]?5|pm₂\\.₅|fine particles?", pm10: "pm\\s?10|pm₁₀|coarse particles?", ozone: "ozone|o3|o₃", nitrogen_dioxide: "no2|no₂|nitrogen dioxide", sulphur_dioxide: "so2|so₂|sul(?:ph|f)ur dioxide", carbon_monoxide: "carbon monoxide|co" };
const ANY = Object.entries(KINDS).map(([key, words]) => `(?<${key}>\\b(?:${words})(?![\\w₂₃]))`).join("|");
const UNIT = "(?:µg|μg|ug|mcg)\\s?\\/?\\s?m\\^?[³3]?|mg\\s?\\/\\s?m\\^?[³3]?|micrograms?(?: per cubic met(?:er|re))?|ppb|ppm";
const round = (value, places = 1) => Number(value.toFixed(places));
const cap = (text) => text.replace(/^./, (letter) => letter.toUpperCase());
const list = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

// A concentration in µg/m³, whatever unit it came in.
function micrograms(key, value, unit = "") {
  const { mass, unit: own } = POLLUTANTS[key];
  const said = unit.toLowerCase();
  if (/^mg/.test(said)) return value * 1000;
  if (/^pp/.test(said)) return mass ? value * mass * (said === own ? 1 : said === "ppm" ? 1000 : 1 / 1000) : value;
  // Carbon monoxide without a unit is quoted in ppm or mg/m³, never in µg/m³.
  return !said && key === "carbon_monoxide" && value < 60 ? value * 1000 : value;
}

// "PM2.5 42 µg/m³, PM10 88, O3 61 ppb": each pollutant with its own figure.
export function amounts(text) {
  const names = [...text.matchAll(new RegExp(ANY, "gi"))].map((match) => ({ key: Object.keys(KINDS).find((key) => match.groups[key]), at: match.index, end: match.index + match[0].length })).filter(({ key, at, end }) => key !== "carbon_monoxide" || /^(?:CO|carbon monoxide)$/i.test(text.slice(at, end)) && text.slice(at, end) !== "co");
  const found = {};
  // Some people write the figure before the name: "42 µg/m³ of PM2.5, 88 of PM10".
  const first = names.length ? text.slice(0, names[0].at).match(new RegExp(`(?<![\\w.])\\d+(?:\\.\\d+)?\\s*(?:${UNIT})?\\s*(?:of\\s+)?$`, "i")) : null;
  names.forEach(({ key, at, end }, i) => {
    if (found[key]) return;
    const after = text.slice(end, names[i + 1]?.at ?? text.length);
    const next = after.match(new RegExp(`^[^\\d.;]{0,40}?(?<![\\w])(\\d+(?:\\.\\d+)?)(?![\\d]*\\s*(?:-?\\s?(?:hours?|h|hr)\\b|%|am\\b|pm\\b|:\\d))\\s*(${UNIT})?`, "i")) ?? after.match(new RegExp(`^[^\\d.;]{0,14}\\d+[- ]?h(?:(?:ou)?rs?)?\\b[^\\d.;]{0,24}?(\\d+(?:\\.\\d+)?)\\s*(${UNIT})?`, "i"));
    const before = text.slice(names[i - 1]?.end ?? 0, at).match(new RegExp(`(?<![\\w.])(\\d+(?:\\.\\d+)?)\\s*(${UNIT})?\\s*(?:of\\s+)?$`, "i"));
    const hit = first ? before : next;
    if (hit) found[key] = { value: Number(hit[1]), unit: hit[2] ?? "" };
  });
  // A unit said once at the end goes for the particles before it.
  const last = Object.values(found).map(({ unit }) => unit).filter((unit) => /^(?:[µμu]g|mcg)/i.test(unit)).at(-1);
  return Object.entries(found).map(([key, { value, unit }]) => ({ key, value, unit: unit || (last && key !== "carbon_monoxide" ? last : ""), mass: micrograms(key, value, unit || (last && key !== "carbon_monoxide" ? last : "")) }));
}

// The index of a mix: each pollutant scored alone, and the highest one wins.
export function composite(text) {
  const rows = amounts(text);
  if (rows.length < 2) return null;
  const scale = scaleFor(text);
  const scores = rows.map((row) => ({ ...row, ...scored(scale, row.key, row.mass) })).filter(({ aqi }) => aqi !== undefined).sort((a, b) => b.aqi - a.aqi);
  if (scores.length < 2) return null;
  const [top, next] = scores;
  const us = scale === "us" || scale === "old";
  const name = (key) => POLLUTANTS[key].name;
  return {
    location: null, aqi: top.aqi, category: top.category, dominant_pollutant: name(top.key), sub_indices: Object.fromEntries(scores.map(({ key, aqi }) => [key, aqi])),
    answer: `The composite air quality index is ${top.aqi}, ${top.category}, on ${scaleName(scale)}. ${cap(name(top.key))} sets it. Each pollutant is scored alone and the highest one is the index, not the average: ${scores.map(({ key, aqi, value, unit, category }) => `${name(key)} at ${value}${unit ? ` ${unit}` : ""} gives ${aqi} (${category})`).join(", ")}.${top.aqi - next.aqi <= 5 && top.aqi !== next.aqi ? ` ${cap(name(next.key))} is close behind.` : ""} ${us ? `This reads the figures as the averages that the scale uses: 24 hours for particles, 8 hours for ozone and carbon monoxide, 1 hour for the other gases. ${levelOf(top.aqi).advice}` : ""}`.trim(),
  };
}

// Runs of three or more numbers, each with the words before it.
function runs(text) {
  const plain = text.replace(new RegExp(KINDS.pm2_5, "gi"), "PMF").replace(new RegExp(KINDS.pm10, "gi"), "PMC").replace(/\b[ons]o?[23]\b/gi, "GAS").replace(/\b\d{1,2}:\d\d(?:\s*[-–]\s*\d{1,2}:\d\d)?\b/g, " ");
  return [...plain.matchAll(/(?<![\w.])\d+(?:\.\d+)?(?:(?:\s*(?:,|;|\/|\||\n)\s*(?:and\s+)?|\s+and\s+|\s+)\d+(?:\.\d+)?(?![\w.%]*[a-z])){2,}/gi)].map((match, i, all) => ({ values: match[0].match(/\d+(?:\.\d+)?/g).map(Number), before: plain.slice(i ? all[i - 1].index + all[i - 1][0].length : 0, match.index), after: plain.slice(match.index + match[0].length, match.index + match[0].length + 40) }));
}
const labelOf = (before, i) => before.replace(/\b(?:PMF|PMC|GAS|hourly|values?|readings?|concentrations?|averages?|over|the|last|past|hours?|for|at|in|on|is|are|was|were|had|has|of|city|and|vs|versus|compare|data|day|from|with|24|24-hour)\b/gi, (word) => (/^(?:city|day)$/i.test(word) ? word : " ")).match(/((?:[Cc]ity|[Dd]ay|[Ss]tation|[Ss]ite|[Mm]onitor|[Ss]ensor|[Zz]one)\s+[A-Z0-9]\w*|\p{Lu}[\p{L}'-]+(?:\s\p{Lu}[\p{L}'-]+)*)[^\p{L}]*$/u)?.[1] ?? `Set ${i + 1}`;

// The EPA's NowCast: newer hours count more when levels are changing.
export function nowcast(values, key) {
  const last = values.slice(-12).reverse();
  const [high, low] = [Math.max(...last), Math.min(...last)];
  const weight = Math.max(high === 0 ? 1 : 1 - (high - low) / high, 0.5);
  if (!["pm2_5", "pm10"].includes(key)) return null;
  const sums = last.reduce(([a, b], value, i) => [a + value * weight ** i, b + weight ** i], [0, 0]);
  return sums[0] / sums[1];
}

export function hourly(text) {
  const sets = runs(text);
  const key = Object.keys(KINDS).find((one) => new RegExp(`\\b(?:${KINDS[one]})(?![\\w₂₃])`, "i").test(text)) ?? (/\b(?:particulate|particles?)\b/i.test(text) ? "pm2_5" : null);
  const isIndex = !key && /\baqi\b/i.test(text);
  if (!sets.length || (!key && !isIndex)) return null;
  const scale = scaleFor(text);
  const unit = text.match(new RegExp(UNIT, "i"))?.[0] ?? "µg/m³";
  const name = key ? POLLUTANTS[key].name : "AQI";
  const rows = sets.map(({ values, before }, i) => {
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const score = isIndex ? { aqi: Math.round(mean), category: levelOf(mean).category } : scored(scale, key, micrograms(key, mean, unit));
    return { label: labelOf(before, i), values, mean, peak: Math.max(...values), low: Math.min(...values), ...score };
  });
  const wantsNow = /\bnow-?cast\b/i.test(text);
  const u = isIndex ? "" : ` ${/^(?:ppb|ppm|mg)/i.test(unit) ? unit : "µg/m³"}`;
  const limit = key && [Number(text.match(/\b(?:above|over|exceed\w*|limit(?: of)?|threshold(?: of)?|guideline(?: of)?|below|under)\s+(\d+(?:\.\d+)?)/i)?.[1] ?? NaN)].find(Number.isFinite);
  const who = key && /\bwho\b|\bworld health\b|\bguideline\b/i.test(text.replace(/\bwho (?:is|are|was|has|should|can)\b/gi, "")) ? WHO[key] : null;
  const said = rows.map(({ label, values, mean, peak, low, aqi, category }) => `${rows.length > 1 ? `${label} averages` : "The average is"} ${round(mean, 2)}${u} over ${values.length} readings${isIndex ? `, ${category}` : `, which is ${scale === "us" || scale === "old" ? "a US AQI of " : "an index of "}${aqi}, ${category}`}, ranging from ${low} to ${peak}`);
  const over = limit !== undefined && limit !== null && Number.isFinite(limit) ? rows.map(({ label, values }) => { const above = values.filter((value) => value > limit).length; return `${above} of ${values.length} readings${rows.length > 1 ? ` in ${label}` : ""} are above ${limit}`; }) : [];
  const short = rows.some(({ values }) => values.length < 18) && key && ["pm2_5", "pm10"].includes(key) ? " A full 24-hour average needs at least 18 hourly readings, so treat this as a part-day figure." : "";
  const worst = [...rows].sort((a, b) => b.mean - a.mean);
  let lead = "";
  if (rows.length > 1) {
    const gap = worst[0].mean - worst.at(-1).mean;
    lead = gap === 0 ? "They have the same average. " : `${worst[0].label} has the worse air, by ${round(gap, 2)}${u} on average${worst[0].category === worst.at(-1).category ? `, though both are ${worst[0].category}` : ""}. `;
  }
  const now = wantsNow && key ? rows.map(({ label, values }) => { const cast = nowcast(values, key); if (cast === null) return null; const { aqi, category } = scored("us", key, cast); return `${rows.length > 1 ? `${label}'s` : "The"} NowCast is ${round(cast)} µg/m³, a US AQI of ${aqi}, ${category}, taking the last value as the newest hour`; }).filter(Boolean) : [];
  const guide = who ? ` The WHO guideline for ${name} is ${who[0]} µg/m³ over ${who[1].replace("-hour", " hours")}, so ${rows.map(({ label, mean }) => `${rows.length > 1 ? label : "this"} is ${micrograms(key, mean, unit) > who[0] ? `${round(micrograms(key, mean, unit) / who[0])} times` : "within"} it`).join(" and ")}.` : "";
  const main = worst[0];
  return {
    location: null, aqi: main.aqi, category: main.category, dominant_pollutant: key ? name : null, average: round(main.mean, 2), compared: rows.length > 1 ? rows.map(({ label, mean, aqi, category }) => ({ location: label, average: round(mean, 2), aqi, category })) : undefined,
    answer: `${now.length ? `${now.join(". ")}. ` : ""}${lead}${said.join(". ")}.${over.length ? ` ${cap(list(over))}.` : ""}${guide}${short}${scale === "us" ? ` ${levelOf(main.aqi).advice}` : ""}`,
  };
}

// One pollutant with several labelled averages, such as "Accra 38 and Kumasi 52 µg/m³".
export function labelled(text) {
  const key = Object.keys(KINDS).find((one) => new RegExp(`\\b(?:${KINDS[one]})(?![\\w₂₃])`, "i").test(text));
  if (!key || !new RegExp(UNIT, "i").test(text)) return null;
  const plain = text.replace(new RegExp(KINDS[key], "gi"), "").replace(/\b(?:WHO|EPA|US|AQI)\b/g, " ");
  const rows = [...plain.matchAll(/(\p{Lu}[\p{L}'-]+(?:\s\p{Lu}[\p{L}'-]*)*)\s*(?:averaged|had|has|is|was|at|recorded|measured|showed|reads?|=|:|\()?\s*(?:an? )?(?:average |mean |level |reading )?(?:of |at )?(\d+(?:\.\d+)?)\s*(?:µg|μg|ug|mcg|ppb|ppm|\)|,|and\b|vs|versus|;)/gu)].map(([, label, value]) => ({ label, value: Number(value) })).filter(({ label }) => !/^(?:Is|Was|What|Which|The|If|A|An|On|In|At|Compare|Does|Did)$/.test(label));
  if (rows.length < 2) return null;
  const unit = text.match(new RegExp(UNIT, "i"))[0];
  const scale = scaleFor(text);
  const scores = rows.map((row) => ({ ...row, ...scored(scale, key, micrograms(key, row.value, unit)) })).sort((a, b) => b.value - a.value);
  const [top] = scores;
  const low = scores.at(-1);
  return { location: null, aqi: top.aqi, category: top.category, dominant_pollutant: POLLUTANTS[key].name, compared: scores.map(({ label, value, aqi, category }) => ({ location: label, average: value, aqi, category })), answer: `${top.label} has the worse air and ${low.label} the better. ${scores.map(({ label, value, aqi, category }) => `${label}: ${value} ${unit} is ${scale === "us" ? "a US AQI of" : "an index of"} ${aqi}, ${category}`).join(". ")}. ${top.label}'s ${POLLUTANTS[key].name} is ${round(top.value / low.value, 2)} times ${low.label}'s.` };
}
export const fromGiven = (text) => hourly(text) ?? composite(text) ?? labelled(text);
