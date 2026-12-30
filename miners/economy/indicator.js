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
  { id: "NY.GDP.MKTP.KD.ZG", pattern: /\b(?:gdp|economy)\b.*\b(?:grow|grew|grown|expand(?:ed)?|contract(?:ed)?)\b|\bhow (?:much|fast) did (?:the )?(?:gdp|economy)\b|\b(?:gdp|economic|output) growth\b|\bgrowth (?:rate )?(?:of|in) (?:real )?gdp\b|\bny\.gdp\.mktp\.kd\.zg\b/, title: "Real GDP growth", unit: "a year" },
];
const [PERCENT, DOLLARS, COUNT] = ["percent", "US dollars", "people"];
const GDP = "(?:gdp|gross domestic product)";
const of = (words) => new RegExp(`(?:${words})(?:[^,;]*(?:%|percent|per cent|percentage|share|ratio)|[^,;]*(?:to|of) ${GDP})|(?:%|percent|per cent|percentage|share|ratio)[^,;]*(?:${words})`);
// Other yearly figures of the World Bank, the narrower ones first.
const MORE = [
  { id: "NY.GDP.PCAP.KD.ZG", pattern: new RegExp(`\\b${GDP} per (?:capita|head|person) growth|growth (?:of|in) (?:real )?${GDP} per (?:capita|head|person)`), title: "Growth of real GDP per person", measure: PERCENT, unit: "a year" },
  { id: "NY.GDP.PCAP.PP.CD", pattern: new RegExp(`\\b${GDP} per (?:capita|head|person)\\b.*\\b(?:ppp|purchasing power)|\\b(?:ppp|purchasing power)\\b.*\\b${GDP} per (?:capita|head|person)`), title: "GDP per person at purchasing power parity", measure: "international dollars" },
  { id: "NY.GDP.PCAP.CD", pattern: new RegExp(`\\b${GDP} \\(?(?:nominal\\)? )?per[ -](?:capita|head|person)|per[ -]capita ${GDP}`), title: "GDP per person (current US dollars)", measure: DOLLARS },
  { id: "NY.GNP.PCAP.CD", pattern: /\b(?:gni|gross national income|income) per (?:capita|head|person)|per capita (?:gni|income)/, title: "Gross national income per person (Atlas method)", measure: DOLLARS },
  { id: "NY.GDP.DEFL.KD.ZG", pattern: /\bdeflator\b/, title: "Inflation by the GDP deflator", measure: PERCENT, unit: "a year" },
  { id: "GC.DOD.TOTL.GD.ZS", pattern: /\b(?:government|public|national|sovereign|central government) debt\b|\bdebt[- ]to[- ]gdp\b/, title: "Central government debt", measure: PERCENT, unit: "of GDP" },
  { id: "BN.CAB.XOKA.GD.ZS", pattern: of("current account"), title: "The current account balance", measure: PERCENT, unit: "of GDP" },
  { id: "BN.CAB.XOKA.CD", pattern: /\bcurrent account\b/, title: "The current account balance", measure: DOLLARS },
  { id: "NE.RSB.GNFS.ZS", pattern: of("trade balance|trade (?:deficit|surplus)|net exports"), title: "The trade balance in goods and services", measure: PERCENT, unit: "of GDP" },
  { id: "NE.RSB.GNFS.CD", pattern: /\btrade (?:balance|deficit|surplus)\b|\bnet exports\b|\bbalance of trade\b/, title: "The trade balance in goods and services", measure: DOLLARS },
  { id: "NE.EXP.GNFS.ZS", pattern: of("exports"), title: "Exports of goods and services", measure: PERCENT, unit: "of GDP" },
  { id: "NE.EXP.GNFS.CD", pattern: /\bexports\b/, title: "Exports of goods and services", measure: DOLLARS },
  { id: "NE.IMP.GNFS.ZS", pattern: of("imports"), title: "Imports of goods and services", measure: PERCENT, unit: "of GDP" },
  { id: "NE.IMP.GNFS.CD", pattern: /\bimports\b/, title: "Imports of goods and services", measure: DOLLARS },
  { id: "NE.TRD.GNFS.ZS", pattern: /\btrade (?:openness|\(?% of gdp|as a (?:share|percentage))/, title: "Trade in goods and services", measure: PERCENT, unit: "of GDP" },
  { id: "BX.KLT.DINV.WD.GD.ZS", pattern: of("foreign direct investment|fdi"), title: "Net inflow of foreign direct investment", measure: PERCENT, unit: "of GDP" },
  { id: "BX.KLT.DINV.CD.WD", pattern: /\b(?:foreign direct investment|fdi)\b/, title: "Net inflow of foreign direct investment", measure: DOLLARS },
  { id: "BX.TRF.PWKR.DT.GD.ZS", pattern: of("remittances?"), title: "Personal remittances received", measure: PERCENT, unit: "of GDP" },
  { id: "BX.TRF.PWKR.CD.DT", pattern: /\bremittances?\b/, title: "Personal remittances received", measure: DOLLARS },
  { id: "FI.RES.TOTL.CD", pattern: /\b(?:foreign|international|total|fx|currency|exchange|official) (?:exchange |currency )?reserves\b|\breserves? (?:assets|including gold)\b/, title: "Total reserves, with gold", measure: DOLLARS },
  { id: "PA.NUS.FCRF", pattern: /\b(?:official )?exchange rate\b/, title: "The official exchange rate, year average", measure: "units of local currency per US dollar" },
  { id: "FR.INR.RINR", pattern: /\breal interest rate\b/, title: "The real interest rate", measure: PERCENT, unit: "" },
  { id: "FR.INR.DPST", pattern: /\bdeposit (?:interest )?rate\b/, title: "The deposit interest rate", measure: PERCENT, unit: "" },
  { id: "FR.INR.LEND", pattern: /\blending (?:interest )?rate\b/, title: "The lending interest rate", measure: PERCENT, unit: "" },
  { id: "GC.TAX.TOTL.GD.ZS", pattern: /\btax (?:revenue|to[- ]gdp|take)\b/, title: "Tax revenue", measure: PERCENT, unit: "of GDP" },
  { id: "NE.CON.GOVT.ZS", pattern: /\bgovernment (?:consumption|spending|expenditure)\b/, title: "Government consumption", measure: PERCENT, unit: "of GDP" },
  { id: "NE.CON.PRVT.ZS", pattern: /\b(?:household|private|consumer) (?:final )?(?:consumption|spending|expenditure)\b/, title: "Household consumption", measure: PERCENT, unit: "of GDP" },
  { id: "NE.GDI.TOTL.ZS", pattern: /\bcapital formation\b|\bgross (?:domestic )?investment\b/, title: "Gross capital formation", measure: PERCENT, unit: "of GDP" },
  { id: "NY.GNS.ICTR.ZS", pattern: /\bsavings?(?: rate)?\b/, title: "Gross savings", measure: PERCENT, unit: "of GDP" },
  { id: "NV.IND.MANF.ZS", pattern: /\bmanufacturing\b/, title: "Manufacturing, value added", measure: PERCENT, unit: "of GDP" },
  { id: "NV.AGR.TOTL.ZS", pattern: /\bagricultur\w*\b/, title: "Agriculture, forestry and fishing, value added", measure: PERCENT, unit: "of GDP" },
  { id: "NV.SRV.TOTL.ZS", pattern: /\bservices? (?:sector|value added|share)\b/, title: "Services, value added", measure: PERCENT, unit: "of GDP" },
  { id: "NV.IND.TOTL.ZS", pattern: /\bindustry\b|\bindustrial (?:sector|value added|share)\b/, title: "Industry with construction, value added", measure: PERCENT, unit: "of GDP" },
  { id: "SL.TLF.CACT.ZS", pattern: /\bparticipation(?: rate)?\b/, title: "Labour force participation", measure: PERCENT, unit: "of people aged 15 and over" },
  { id: "SL.TLF.TOTL.IN", pattern: /^(?:total |size of )?(?:the )?(?:labou?r force|workforce)(?: size| total)?$/, title: "The labour force", measure: COUNT },
  { id: "SI.POV.GINI", pattern: /\bgini\b|\bincome inequality\b/, title: "The Gini index", measure: "points" },
  { id: "SP.POP.GROW", pattern: /\bpopulation growth\b|\bgrowth (?:of|in) (?:the )?population\b/, title: "Population growth", measure: PERCENT, unit: "a year" },
  { id: "SP.DYN.LE00.IN", pattern: /\blife expectancy\b/, title: "Life expectancy at birth", measure: "years" },
  { id: "SP.DYN.TFRT.IN", pattern: /\bfertility\b|\b(?:births|children) per (?:woman|mother)\b/, title: "The fertility rate", measure: "births per woman" },
  { id: "SP.DYN.IMRT.IN", pattern: /\binfant (?:mortality|deaths?)\b/, title: "Infant mortality", measure: "deaths per 1,000 live births" },
  { id: "SP.DYN.CBRT.IN", pattern: /\bbirth rate\b/, title: "The birth rate", measure: "births per 1,000 people" },
  { id: "SP.DYN.CDRT.IN", pattern: /\bdeath rate\b/, title: "The death rate", measure: "deaths per 1,000 people" },
  { id: "SI.POV.NAHC", pattern: /\bnational poverty\b/, title: "People below the national poverty line", measure: PERCENT, unit: "of the population" },
  { id: "SI.POV.DDAY", pattern: /\bpoverty\b/, title: "People in extreme poverty, by the World Bank's line,", measure: PERCENT, unit: "of the population" },
  { id: "SE.ADT.LITR.ZS", pattern: /\bliteracy\b/, title: "Adult literacy", measure: PERCENT, unit: "of people aged 15 and over" },
  { id: "IT.NET.USER.ZS", pattern: /\binternet (?:users?|use|usage|penetration|access)\b/, title: "Internet use", measure: PERCENT, unit: "of the population" },
  { id: "EG.ELC.ACCS.ZS", pattern: /\b(?:access to electricity|electricity access|electrification)\b/, title: "Access to electricity", measure: PERCENT, unit: "of the population" },
  { id: "SH.XPD.CHEX.GD.ZS", pattern: /\bhealth(?:care)? (?:spending|expenditure)\b/, title: "Health spending", measure: PERCENT, unit: "of GDP" },
  { id: "SE.XPD.TOTL.GD.ZS", pattern: /\beducation (?:spending|expenditure)\b/, title: "Government spending on education", measure: PERCENT, unit: "of GDP" },
  { id: "MS.MIL.XPND.GD.ZS", pattern: /\b(?:military|defen[cs]e) (?:spending|expenditure|budget)\b/, title: "Military spending", measure: PERCENT, unit: "of GDP" },
  { id: "SP.URB.TOTL.IN.ZS", pattern: /\burban(?:i[sz]ation)?\b/, title: "The urban population", measure: PERCENT, unit: "of the population" },
  { id: "SP.POP.TOTL", pattern: /\bpopulation\b/, title: "The population", measure: COUNT },
  { id: "NY.GDP.MKTP.PP.CD", pattern: new RegExp(`\\b${GDP}\\b(?!.*growth).*\\b(?:ppp|purchasing power)|\\b(?:ppp|purchasing power)\\b.*\\b${GDP}\\b(?!.*growth)`), title: "GDP at purchasing power parity", measure: "international dollars" },
  { id: "NY.GDP.MKTP.KD", pattern: new RegExp(`\\b(?:real|constant[- ]price|inflation[- ]adjusted) ${GDP}\\b(?!.*growth)|\\b${GDP}\\b(?!.*growth).*\\bconstant\\b`), title: "Real GDP (constant 2015 US dollars)", measure: DOLLARS },
  { id: "NY.GNP.MKTP.CD", pattern: /\b(?:gni|gnp|gross national (?:income|product))\b/, title: "Gross national income (current US dollars)", measure: DOLLARS },
  { id: "NY.GDP.MKTP.CD", pattern: new RegExp(`\\b${GDP}\\b(?!.*(?:growth|grew|grow|change))`), title: "GDP (current US dollars)", measure: DOLLARS },
];
const NARROWER = /\b(?:core|food|producer|ppi|quarter\w*|per capita (?:un|infl)\w*|rural|urban(?= (?:un|jobless|infl|poverty))|black|hispanic|graduates?)\b/;

const REGIONS = {
  world: ["WLD", "the world"], global: ["WLD", "the world"], "european union": ["EUU", "the European Union"], eu: ["EUU", "the European Union"], "euro area": ["EMU", "the euro area"], eurozone: ["EMU", "the euro area"],
  oecd: ["OED", "OECD members"], "oecd members": ["OED", "OECD members"], "sub-saharan africa": ["SSF", "Sub-Saharan Africa"], "south asia": ["SAS", "South Asia"], "arab world": ["ARB", "the Arab World"],
  "latin america and caribbean": ["LCN", "Latin America and the Caribbean"], "latin america and the caribbean": ["LCN", "Latin America and the Caribbean"], "north america": ["NAC", "North America"],
  "middle east and north africa": ["MEA", "the Middle East and North Africa"], mena: ["MEA", "the Middle East and North Africa"], "east asia and pacific": ["EAS", "East Asia and the Pacific"], "east asia and the pacific": ["EAS", "East Asia and the Pacific"], "europe and central asia": ["ECS", "Europe and Central Asia"],
  "high income countries": ["HIC", "high-income countries"], "middle income countries": ["MIC", "middle-income countries"], "low income countries": ["LIC", "low-income countries"], "least developed countries": ["LDC", "the least developed countries"],
};

export function parseIndicator(text) {
  const code = text.trim().toUpperCase().match(/^[A-Z]{2}\.[A-Z0-9]{2,5}(?:\.[A-Z0-9]{1,5}){0,4}$/)?.[0];
  const known = code && [...INDICATORS, ...MORE].find(({ id }) => id === code);
  if (known) return known;
  const words = plain(text);
  const more = NARROWER.test(words) ? null : MORE.find(({ pattern }) => pattern.test(words) || pattern.test(text.toLowerCase()));
  if (more) return more;
  const found = INDICATORS.filter(({ pattern }) => pattern.test(words));
  if (found.length === 0 || NARROWER.test(words)) throw notCovered("I have yearly unemployment, inflation, GDP (nominal, real, per person, at purchasing power parity and its growth), population, trade, debt, investment, reserves, the shares of industry, life expectancy, poverty, literacy, internet use, and health, education and military spending from the World Bank.");
  if (found.length > 1 && !found.every(({ id }) => id.startsWith("SL.UEM."))) throw notCovered("Ask for one indicator at a time.");
  return found[0];
}

export function parsePlace(text) {
  const named = plain(text).replace(/^the /, "");
  const region = Object.hasOwn(REGIONS, named) ? REGIONS[named] : null;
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

const SCALES = [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"]];

function amount(value, measure) {
  const [scale, word] = SCALES.find(([size]) => Math.abs(value) >= size) ?? [1, ""];
  const digits = scale > 1 ? Number((value / scale).toFixed(2)) : Number(value.toFixed(Math.abs(value) >= 1000 ? 0 : 2));
  const said = `${Math.abs(digits).toLocaleString("en-US")}${word ? ` ${word}` : ""}`;
  return `${digits < 0 ? "-" : ""}${measure === "US dollars" ? "$" : ""}${said}${measure === "US dollars" ? "" : ` ${measure}`}`;
}

async function loadSeries(indicator, place) {
  const ask = (timeoutMs) => fetchJson(`https://${HOST}/v2/country/${place.code}/indicator/${indicator.id}?format=json&per_page=200`, {
    name: "The World Bank", hosts: [HOST], timeoutMs, cf: edgeCache(86_400),
  });
  // One request in ten or so hangs, and the next one is quick.
  const { data } = await ask(6000).catch((error) => {
    if (error.status !== 503) throw error;
    return ask(12_000);
  }).catch((error) => {
    if (error.status !== 503) throw error;
    return ask(12_000);
  });
  const rows = data?.[1];
  if (!Array.isArray(rows)) {
    if (data?.[0]?.message || data?.[0]?.total === 0) throw notFound(`The World Bank has no data for ${place.name}.`);
    throw unavailable("The World Bank's answer has changed, so I can't read it safely.");
  }
  const values = {};
  const iso3 = rows.find((row) => /^[A-Z]{3}$/.test(row?.countryiso3code))?.countryiso3code ?? null;
  for (const row of rows) {
    if (row?.indicator?.id === indicator.id && Number.isFinite(row.value) && /^\d{4}$/.test(row.date)) values[row.date] = row.value;
  }
  return { values, iso3, updated: data[0]?.lastupdated ?? null };
}

// General government debt, for the many countries whose central government figure stopped years ago.
async function newerDebt(place, iso3, wanted, now) {
  const last = new Date(now).getUTCFullYear() - 1;
  const { status, text } = await fetchText(`https://${FRED}/graph/fredgraph.csv?id=GGGDTA${iso3}188N`, { name: "FRED", hosts: [FRED], cf: edgeCache(86_400) });
  if (status === 404 || !/^observation_date,/i.test(text)) return null;
  const rows = text.trim().split(/\r?\n/).slice(1).map((line) => line.split(",")).filter(([day, cell]) => Number(day.slice(0, 4)) <= last && /^\d+(?:\.\d+)?$/.test(cell ?? ""));
  const at = wanted === null ? rows.length - 1 : rows.findIndex(([day]) => day.startsWith(String(wanted)));
  if (at < 0) return null;
  const [year, value] = [Number(rows[at][0].slice(0, 4)), Number(rows[at][1])];
  const said = `${Number(value.toFixed(2))}%`;
  return {
    rate_pct: value, unit: "percent", indicator: `GGGDTA${iso3}188N`, country: place.name, country_code: place.code, year, source: "FRED, Federal Reserve Bank of St. Louis", source_updated: null,
    answer: `${said}. General government gross debt in ${place.name} was ${said} of GDP in ${year}${wanted === null ? ", the latest year published" : ""}, from FRED (GGGDTA${iso3}188N).${at > 0 ? ` In ${rows[at - 1][0].slice(0, 4)} it was ${Number(Number(rows[at - 1][1]).toFixed(2))}%.` : ""}`,
  };
}

export async function readIndicator({ indicator: rawIndicator, country, year: rawYear }, cached, now = Date.now()) {
  const indicator = parseIndicator(rawIndicator);
  const place = parsePlace(country);
  const wanted = parseYear(rawYear, now);
  const month = parseMonth(rawYear) ?? parseMonth(rawIndicator);
  const monthly = indicator.id === "SL.UEM.TOTL.ZS" && (month || wanted === null) ? await cached(`month ${place.code} ${month}`, () => monthlyRate(place, month, now)).catch(() => null) : null;
  if (monthly) return monthly;
  const { values, iso3, updated } = await cached(`${indicator.id} ${place.code}`, () => loadSeries(indicator, place));
  const years = Object.keys(values).sort();
  if (indicator.id === "GC.DOD.TOTL.GD.ZS" && iso3 && (wanted === null ? Number(years.at(-1) ?? 0) < new Date(now).getUTCFullYear() - 3 : values[wanted] === undefined)) {
    const found = await cached(`debt ${iso3} ${wanted}`, () => newerDebt(place, iso3, wanted, now)).catch(() => null);
    if (found) return found;
  }
  if (years.length === 0) throw notFound(`The World Bank has no ${indicator.title.toLowerCase()} for ${place.name}.`);
  const year = wanted === null ? years.at(-1) : String(wanted);
  if (values[year] === undefined && indicator.id === "SL.UEM.TOTL.ZS" && year > years.at(-1)) {
    const found = await cached(`year ${place.code} ${year}`, () => yearSoFar(place, year)).catch(() => null);
    if (found) return found;
  }
  if (values[year] === undefined) throw notFound(`The World Bank has no ${indicator.title.toLowerCase()} for ${place.name} in ${year}. It covers ${years[0]} to ${years.at(-1)}.`);
  const value = values[year];
  const before = years.filter((one) => one < year).at(-1);
  const past = (say) => (before ? ` In ${before} it was ${say(values[before])}.` : "");
  if (indicator.measure && indicator.measure !== PERCENT) {
    const said = amount(value, indicator.measure);
    return {
      rate_pct: null, value, unit: indicator.measure, indicator: indicator.id, country: place.name, country_code: place.code, year: Number(year), source: "World Bank, World Development Indicators", source_updated: updated,
      answer: `${said}. ${indicator.title} in ${place.name} was ${said}${Math.abs(value) >= 1e6 ? ` (${Math.round(value).toLocaleString("en-US")})` : ""} in ${year}${wanted === null ? ", the latest year published" : ""}, from the World Bank (${indicator.id}).${past((one) => amount(one, indicator.measure))}`,
    };
  }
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
    answer: `${shown}%. ${indicator.title} in ${place.name} was ${shown}%${indicator.unit ? ` ${indicator.unit}` : ""} in ${year}${wanted === null ? ", the latest year published" : ""}, from the World Bank (${indicator.id}).${past((one) => `${Number(one.toFixed(3))}%`)}`,
  };
}
