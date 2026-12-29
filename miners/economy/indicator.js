import { badInput, notCovered, notFound, unavailable } from "../../lib/errors.js";
import { countryName, findCountry, plain } from "../../lib/countries.js";
import { edgeCache, fetchJson, fetchText } from "../../lib/upstream.js";

const HOST = "api.worldbank.org";
const FIRST_YEAR = 1960;

const INDICATORS = [
  { id: "SL.UEM.TOTL.FE.ZS", pattern: /\b(?:female|wom[ae]n)\b.*\b(?:un|jobless)|\bunemploy.*\b(?:female|wom[ae]n)\b/, title: "Female unemployment rate", unit: "of the female labour force" },
  { id: "SL.UEM.TOTL.MA.ZS", pattern: /\b(?:male|m[ae]n)\b.*\b(?:un|jobless)|\bunemploy.*\b(?:male|m[ae]n)\b/, title: "Male unemployment rate", unit: "of the male labour force" },
  { id: "SL.UEM.1524.ZS", pattern: /\byouth\b.*\bunemploy|\bunemploy.*\b(?:youth|15[- ]?(?:to|-)[- ]?24)\b/, title: "Youth unemployment rate", unit: "of the labour force aged 15 to 24" },
  { id: "SL.UEM.TOTL.ZS", pattern: /\b(?:un|jobless)[a-z]*ment\b|\bjobless(?:ness)?\b|\bsl\.uem\.totl\.zs\b/, title: "Unemployment rate", unit: "of the total labour force" },
  { id: "FP.CPI.TOTL.ZG", pattern: /\binflation\b|\bcpi\b|\bconsumer prices?\b|\bfp\.cpi\.totl\.zg\b/, title: "Consumer price inflation", unit: "a year" },
  { id: "NY.GDP.MKTP.KD.ZG", pattern: /\b(?:gdp|economic|output) growth\b|\bgrowth (?:rate )?(?:of|in) (?:real )?gdp\b|\bny\.gdp\.mktp\.kd\.zg\b/, title: "Real GDP growth", unit: "a year" },
];
const NARROWER = /\b(?:core|food|producer|ppi|quarter\w*|per capita|rural|urban|black|hispanic|graduates?)\b/;

const REGIONS = {
  world: ["WLD", "the world"], global: ["WLD", "the world"], "european union": ["EUU", "the European Union"], eu: ["EUU", "the European Union"], "euro area": ["EMU", "the euro area"], eurozone: ["EMU", "the euro area"],
  oecd: ["OED", "OECD members"], "oecd members": ["OED", "OECD members"], "sub-saharan africa": ["SSF", "Sub-Saharan Africa"], "south asia": ["SAS", "South Asia"], "arab world": ["ARB", "the Arab World"],
  "latin america and caribbean": ["LCN", "Latin America and the Caribbean"], "latin america and the caribbean": ["LCN", "Latin America and the Caribbean"], "north america": ["NAC", "North America"],
};

export function parseIndicator(text) {
  const words = plain(text);
  const found = INDICATORS.filter(({ pattern }) => pattern.test(words));
  if (found.length === 0 || NARROWER.test(words)) throw notCovered("I have the yearly unemployment rate, youth unemployment rate, consumer price inflation and real GDP growth.");
  if (found.length > 1 && !found.every(({ id }) => id.startsWith("SL.UEM."))) throw notCovered("Ask for one indicator at a time.");
  return found[0];
}

export function parsePlace(text) {
  const region = Object.hasOwn(REGIONS, plain(text)) ? REGIONS[plain(text)] : null;
  if (region) return { code: region[0], name: region[1] };
  const code = findCountry(text) ?? findCountry(text.replace(/\s*\([^)]*\)|,.*$/g, "").replace(/^in\s+/i, ""));
  if (!code) throw badInput(`I don't recognise "${text.slice(0, 60)}" as a country. Send its name or its two or three-letter code.`);
  return { code, name: countryName(code) };
}

export function parseYear(text, now) {
  if (text === undefined || /^(?:latest|current|most recent|now)$/i.test(text)) return null;
  const [found] = text.match(/(?<!\d)\d{4}(?!\d)/g) ?? [];
  if (!found || /^-|\d{5}|\d\.\d/.test(text)) throw badInput("year must be a four-digit year, or left out for the latest.");
  const year = Number(found);
  if (year < FIRST_YEAR || year > new Date(now).getUTCFullYear()) throw badInput(`year must be between ${FIRST_YEAR} and this year.`);
  return year;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// "2026-11" or "November 2026" as 2026-11, or null.
export function parseMonth(text = "") {
  const [, year, digits] = text.match(/(?<!\d)(\d{4})-(0[1-9]|1[0-2])(?!\d)/) ?? [];
  if (year) return `${year}-${digits}`;
  const at = MONTHS.indexOf(text.toLowerCase().match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/)?.[1]);
  const named = text.match(/(?<!\d)\d{4}(?!\d)/)?.[0];
  return at >= 0 && named ? `${named}-${String(at + 1).padStart(2, "0")}` : null;
}

// Monthly unemployment, which national offices and the OECD publish sooner than the World Bank's yearly figure.
const FRED = "fred.stlouisfed.org";
const MONTHLY = new Set("AT AU BE CA CZ DE DK ES FI FR GB GR HU IE IT JP KR MX NL NO PL PT SE US".split(" "));
const STALE_MS = 170 * 86_400_000;

async function monthlyRate(place, month, now) {
  if (!MONTHLY.has(place.code)) return null;
  const id = place.code === "US" ? "UNRATE" : `LRHUTTTT${place.code}M156S`;
  const from = month ? `${month}-01` : new Date(now - STALE_MS).toISOString().slice(0, 10);
  const { status, text } = await fetchText(`https://${FRED}/graph/fredgraph.csv?id=${id}&cosd=${from}${month ? `&coed=${month}-28` : ""}`, { name: "FRED", hosts: [FRED], cf: edgeCache(21_600) });
  if (status === 404 || !/^observation_date,/i.test(text)) return null;
  const [day, value] = text.trim().split(/\r?\n/).slice(1).map((line) => line.split(",")).filter(([, cell]) => /^\d+(?:\.\d+)?$/.test(cell ?? "")).at(-1) ?? [];
  if (!day || (month && !day.startsWith(month))) return null;
  const rate = Number(value);
  const when = new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  return {
    rate_pct: rate, unit: "percent", indicator: id, country: place.name, country_code: place.code, year: Number(day.slice(0, 4)), month: day.slice(0, 7), source: "FRED, Federal Reserve Bank of St. Louis", source_updated: null,
    answer: `${Number(rate.toFixed(2))}%. The ${place.code === "US" ? "" : "harmonised "}unemployment rate in ${place.name} was ${Number(rate.toFixed(2))}% in ${when}${month ? "" : ", the latest month published"}, from FRED (${id}).`,
  };
}

// A year that the World Bank hasn't published yet, as the average of its months so far.
async function yearSoFar(place, year) {
  if (!MONTHLY.has(place.code)) return null;
  const id = place.code === "US" ? "UNRATE" : `LRHUTTTT${place.code}M156S`;
  const { status, text } = await fetchText(`https://${FRED}/graph/fredgraph.csv?id=${id}&cosd=${year}-01-01&coed=${year}-12-31`, { name: "FRED", hosts: [FRED], cf: edgeCache(21_600) });
  if (status === 404 || !/^observation_date,/i.test(text)) return null;
  const rows = text.trim().split(/\r?\n/).slice(1).map((line) => line.split(",")).filter(([day, cell]) => day.startsWith(year) && /^\d+(?:\.\d+)?$/.test(cell ?? ""));
  if (rows.length === 0) return null;
  const mean = Number((rows.reduce((sum, [, cell]) => sum + Number(cell), 0) / rows.length).toFixed(2));
  return {
    rate_pct: mean, unit: "percent", indicator: id, country: place.name, country_code: place.code, year: Number(year), month: null, source: "FRED, Federal Reserve Bank of St. Louis", source_updated: null,
    answer: `${mean}%. The unemployment rate in ${place.name} averaged ${mean}% over the ${rows.length} months of ${year} published so far, from FRED (${id}).`,
  };
}

async function loadSeries(indicator, place) {
  const { data } = await fetchJson(`https://${HOST}/v2/country/${place.code}/indicator/${indicator.id}?format=json&per_page=200`, {
    name: "The World Bank", hosts: [HOST], timeoutMs: 9000, cf: edgeCache(86_400),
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
  const month = parseMonth(rawYear) ?? parseMonth(rawIndicator);
  const monthly = indicator.id === "SL.UEM.TOTL.ZS" && (month || wanted === null) ? await cached(`month ${place.code} ${month}`, () => monthlyRate(place, month, now)).catch(() => null) : null;
  if (monthly) return monthly;
  const { values, updated } = await cached(`${indicator.id} ${place.code}`, () => loadSeries(indicator, place));
  const years = Object.keys(values).sort();
  if (years.length === 0) throw notFound(`The World Bank has no ${indicator.title.toLowerCase()} for ${place.name}.`);
  const year = wanted === null ? years.at(-1) : String(wanted);
  if (values[year] === undefined && indicator.id === "SL.UEM.TOTL.ZS" && year > years.at(-1)) {
    const found = await cached(`year ${place.code} ${year}`, () => yearSoFar(place, year)).catch(() => null);
    if (found) return found;
  }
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
