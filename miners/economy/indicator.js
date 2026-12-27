import { badInput, notCovered, notFound, unavailable } from "../../lib/errors.js";
import { countryName, findCountry, plain } from "../../lib/countries.js";
import { fetchJson } from "../../lib/upstream.js";

const HOST = "api.worldbank.org";
const FIRST_YEAR = 1960;

const INDICATORS = [
  { id: "SL.UEM.1524.ZS", pattern: /\byouth\b.*\bunemploy|\bunemploy.*\b(?:youth|15[- ]?(?:to|-)[- ]?24)\b/, title: "Youth unemployment rate", unit: "of the labour force aged 15 to 24" },
  { id: "SL.UEM.TOTL.ZS", pattern: /\b(?:un|jobless)[a-z]*ment\b|\bjobless(?:ness)?\b|\bsl\.uem\.totl\.zs\b/, title: "Unemployment rate", unit: "of the total labour force" },
  { id: "FP.CPI.TOTL.ZG", pattern: /\binflation\b|\bcpi\b|\bconsumer prices?\b|\bfp\.cpi\.totl\.zg\b/, title: "Consumer price inflation", unit: "a year" },
  { id: "NY.GDP.MKTP.KD.ZG", pattern: /\b(?:gdp|economic|output) growth\b|\bgrowth (?:rate )?(?:of|in) (?:real )?gdp\b|\bny\.gdp\.mktp\.kd\.zg\b/, title: "Real GDP growth", unit: "a year" },
];
const NARROWER = /\b(?:female|male|women|men|core|food|producer|ppi|quarter\w*|month\w*|per capita|rural|urban|black|hispanic|graduates?)\b/;

const REGIONS = {
  world: ["WLD", "the world"], global: ["WLD", "the world"], "european union": ["EUU", "the European Union"], eu: ["EUU", "the European Union"], "euro area": ["EMU", "the euro area"], eurozone: ["EMU", "the euro area"],
  oecd: ["OED", "OECD members"], "oecd members": ["OED", "OECD members"], "sub-saharan africa": ["SSF", "Sub-Saharan Africa"], "south asia": ["SAS", "South Asia"], "arab world": ["ARB", "the Arab World"],
  "latin america and caribbean": ["LCN", "Latin America and the Caribbean"], "latin america and the caribbean": ["LCN", "Latin America and the Caribbean"], "north america": ["NAC", "North America"],
};

export function parseIndicator(text) {
  const words = plain(text);
  const found = INDICATORS.filter(({ pattern }) => pattern.test(words));
  if (found.length === 0 || NARROWER.test(words)) throw notCovered("I have the yearly unemployment rate, youth unemployment rate, consumer price inflation and real GDP growth.");
  if (found.length > 1 && found[0].id !== "SL.UEM.1524.ZS") throw notCovered("Ask for one indicator at a time.");
  return found[0];
}

export function parsePlace(text) {
  const region = Object.hasOwn(REGIONS, plain(text)) ? REGIONS[plain(text)] : null;
  if (region) return { code: region[0], name: region[1] };
  const code = findCountry(text);
  if (!code) throw badInput(`I don't recognise "${text.slice(0, 60)}" as a country. Send its name or its two or three-letter code.`);
  return { code, name: countryName(code) };
}

export function parseYear(text, now) {
  if (text === undefined || /^(?:latest|current|most recent|now)$/i.test(text)) return null;
  if (!/^\d{4}$/.test(text)) throw badInput("year must be a four-digit year, or left out for the latest.");
  const year = Number(text);
  if (year < FIRST_YEAR || year > new Date(now).getUTCFullYear()) throw badInput(`year must be between ${FIRST_YEAR} and this year.`);
  return year;
}

async function loadSeries(indicator, place) {
  const { data } = await fetchJson(`https://${HOST}/v2/country/${place.code}/indicator/${indicator.id}?format=json&per_page=200`, {
    name: "The World Bank", hosts: [HOST], timeoutMs: 9000, cf: { cacheEverything: true, cacheTtl: 86_400 },
  });
  const rows = data?.[1];
  if (!Array.isArray(rows)) {
    if (data?.[0]?.message || data?.[0]?.total === 0) throw notFound(`The World Bank has no data for ${place.name}.`);
    throw unavailable("The World Bank's answer has changed, so I can't read it safely.");
  }
  const values = {};
  for (const row of rows) {
    if (row?.indicator?.id === indicator.id && Number.isFinite(row.value) && /^\d{4}$/.test(row.date)) values[row.date] = row.value;
  }
  return { values, updated: data[0]?.lastupdated ?? null };
}

export async function readIndicator({ indicator: rawIndicator, country, year: rawYear }, cached, now = Date.now()) {
  const indicator = parseIndicator(rawIndicator);
  const place = parsePlace(country);
  const wanted = parseYear(rawYear, now);
  const { values, updated } = await cached(`${indicator.id} ${place.code}`, () => loadSeries(indicator, place));
  const years = Object.keys(values).sort();
  if (years.length === 0) throw notFound(`The World Bank has no ${indicator.title.toLowerCase()} for ${place.name}.`);
  const year = wanted === null ? years.at(-1) : String(wanted);
  if (values[year] === undefined) throw notFound(`The World Bank has no ${indicator.title.toLowerCase()} for ${place.name} in ${year}. It covers ${years[0]} to ${years.at(-1)}.`);
  const value = values[year];
  const shown = Number(value.toFixed(3));
  return {
    rate_pct: value,
    unit: "percent",
    indicator: indicator.id,
    country: place.name,
    country_code: place.code,
    year: Number(year),
    source: "World Bank, World Development Indicators",
    source_updated: updated,
    answer: `${shown}%. ${indicator.title} in ${place.name} was ${shown}% ${indicator.unit} in ${year}${wanted === null ? ", the latest year published" : ""}, from the World Bank (${indicator.id}).`,
  };
}
