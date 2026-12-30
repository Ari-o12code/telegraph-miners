import { countryName, findCountry, plain } from "../../lib/countries.js";
import { notCovered, notFound, unavailable } from "../../lib/errors.js";
import { fetchJson, fetchText, whenFree } from "../../lib/upstream.js";
import { DAY_MS, addDays, lastDayOf, spanOf } from "./when.js";

const FRED = "fred.stlouisfed.org";
const ECB = "data-api.ecb.europa.eu";
const BOE = "www.bankofengland.co.uk";
const BOC = "www.bankofcanada.ca";
const BIS = "stats.bis.org";
const WORLD_BANK = "api.worldbank.org";
const DBNOMICS = "api.db.nomics.world";

// Each entry: words that name the rate, its title, the publisher's own series, and FRED's copy of it.
// ECB series without a FRED copy are read from DBnomics, which republishes them, when the ECB is down.
const NAMED = [
  [/credit cards?\b.*\b(?:assessed|accruing|carry\w*|revolv\w*)|\b(?:assessed|accruing|carry\w*|revolv\w*)\b.*credit cards?/, "The average US credit card rate on accounts assessed interest", "fred", "TERMCBCCINTNS"],
  [/credit cards?/, "The average US credit card rate at commercial banks, all accounts", "fred", "TERMCBCCALLNS"],
  [/personal loans?|unsecured (?:consumer )?loans?/, "The average US 24-month personal loan rate at commercial banks", "fred", "TERMCBPER24NS"],
  [/(?:auto|car|vehicle)\b.*\b(?:72|seventy[- ]two|6|six)[- ]?(?:mo|year|yr)|\b(?:72|6|six)[- ]?(?:mo\w*|year|yr)\b.*\b(?:auto|car|vehicle)/, "The average US 72-month new car loan rate at commercial banks", "fred", "RIFLPBCIANM72NM"],
  [/(?:auto|car|vehicle)\b.*\b(?:48|forty[- ]eight|4|four)[- ]?(?:mo|year|yr)|\b(?:48|4|four)[- ]?(?:mo\w*|year|yr)\b.*\b(?:auto|car|vehicle)/, "The average US 48-month new car loan rate at commercial banks", "fred", "TERMCBAUTO48NS"],
  [/\b(?:auto|car|vehicle)s?\b/, "The average US 60-month new car loan rate at commercial banks", "fred", "RIFLPBCIANM60NM"],
  [/\bfha\b/, "The average US 30-year FHA mortgage rate", "fred", "OBMMIFHA30YF"],
  [/\bva\b|veterans?/, "The average US 30-year VA mortgage rate", "fred", "OBMMIVA30YF"],
  [/\busda\b/, "The average US 30-year USDA mortgage rate", "fred", "OBMMIUSDA30YF"],
  [/\bjumbo\b/, "The average US 30-year jumbo mortgage rate", "fred", "OBMMIJUMBO30YF"],
  [/\bconforming\b/, "The average US 30-year conforming mortgage rate", "fred", "OBMMIC30YF"],
  [/\biorb\b|\bioer\b|reserve balances|interest on (?:excess )?reserves/, "The Fed's interest rate on reserve balances", "fred", "IORB"],
  [/reverse repo|\bon ?rrp\b|\brrp\b/, "The Fed's overnight reverse repo award rate", "fred", "RRPONTSYAWARD"],
  [/\bmoody'?s?\b.*\bbaa\b|\bbaa\b/, "Moody's seasoned Baa corporate bond yield", "fred", "DBAA"],
  [/\bmoody'?s?\b.*\baaa\b|\baaa\b.*\bcorporate\b|\bcorporate\b.*\baaa\b/, "Moody's seasoned Aaa corporate bond yield", "fred", "DAAA"],
  [/commercial paper.*\bnon-?financial\b|\bnon-?financial\b.*commercial paper/, "The US 3-month AA nonfinancial commercial paper rate", "fred", "DCPN3M"],
  [/commercial paper/, "The US 3-month AA financial commercial paper rate", "fred", "DCPF3M"],
  [/(?:4|four)[- ]?w(?:ee)?k\b.*\bbills?|\bdtb4wk\b|(?:1|one)[- ]month\b.*\bbills?\b/, "The US 4-week Treasury bill secondary market rate", "fred", "DTB4WK"],
  [/(?:3|three|13|thirteen)[- ]?(?:mo|w)\w*\b.*\b(?:t-?|treasury )bills?\b|\b(?:t-?|treasury )bills?\b.*\b(?:3|three|13)[- ]?(?:mo|w)\w*|\bdtb3\b/, "The US 3-month Treasury bill secondary market rate", "fred", "DTB3"],
  [/(?:6|six|26)[- ]?(?:mo|w)\w*\b.*\b(?:t-?|treasury )bills?\b|\b(?:t-?|treasury )bills?\b.*\b(?:6|six|26)[- ]?(?:mo|w)\w*|\bdtb6\b/, "The US 6-month Treasury bill secondary market rate", "fred", "DTB6"],
  [/(?:1|one|52)[- ]?(?:y|w)\w*\b.*\b(?:t-?|treasury )bills?\b|\b(?:t-?|treasury )bills?\b.*\b(?:1|one|52)[- ]?(?:y|w)\w*|\bdtb1yr\b/, "The US 1-year Treasury bill secondary market rate", "fred", "DTB1YR"],
  [/marginal lending/, "The ECB's marginal lending facility rate", "ecb", "FM.D.U2.EUR.4F.KR.MLFR.LEV", "ECBMLFR"],
  [/main refinancing|\bmro\b|\bmrr\b|refi(?:nancing)? rate.*\b(?:ecb|euro)|\b(?:ecb|euro)\b.*refi/, "The ECB's main refinancing operations rate", "ecb", "FM.D.U2.EUR.4F.KR.MRR_FR.LEV", "ECBMRRFR"],
  [/deposit facility|\bdfr\b/, "The ECB's deposit facility rate", "ecb", "FM.D.U2.EUR.4F.KR.DFR.LEV", "ECBDFR"],
  [/[€e]str\b|euro short[- ]term/, "The euro short-term rate (€STR)", "ecb", "EST.B.EU000A2X2A25.WT", "ECBESTRVOLWGTTRMDMNRT"],
  [/(?:12|twelve)[- ]?mo\w*.*euribor|euribor.*(?:12|twelve)[- ]?mo|(?:1|one)[- ]?y\w*.*euribor|euribor.*(?:1|one)[- ]?y/, "12-month Euribor, monthly average", "ecb", "FM.M.U2.EUR.RT.MM.EURIBOR1YD_.HSTA"],
  [/(?:6|six)[- ]?mo\w*.*euribor|euribor.*(?:6|six)[- ]?mo/, "6-month Euribor, monthly average", "ecb", "FM.M.U2.EUR.RT.MM.EURIBOR6MD_.HSTA"],
  [/(?:\b1|one)[- ]?mo\w*.*euribor|euribor.*(?:\b1|one)[- ]?mo/, "1-month Euribor, monthly average", "ecb", "FM.M.U2.EUR.RT.MM.EURIBOR1MD_.HSTA"],
  [/euribor/, "3-month Euribor, monthly average", "ecb", "FM.M.U2.EUR.RT.MM.EURIBOR3MD_.HSTA"],
  [/\bsonia\b|sterling overnight/, "SONIA, the sterling overnight index average", "boe", "IUDSOIA", "IUDSOIA"],
  [/\bcorra\b|canadian overnight repo/, "CORRA, the Canadian overnight repo rate average", "boc", "AVG.INTWO"],
  [/canad\w*.*\bprime\b|\bprime\b.*canad/, "The Canadian banks' prime rate", "boc", "V80691311"],
];
const UK = /\buk\b|britain|british|england|united kingdom/;
const PLACED = [
  [/canad\w*/, /\b(?:3|three)[- ]?y/, "The average posted rate on a 3-year mortgage at Canadian banks", "boc", "V80691334"],
  [/canad\w*/, /\b(?:1|one)[- ]?y/, "The average posted rate on a 1-year mortgage at Canadian banks", "boc", "V80691333"],
  [/canad\w*/, /./, "The average posted rate on a 5-year mortgage at Canadian banks", "boc", "V80691335"],
  [UK, /\b(?:2|two)[- ]?y/, "The average UK rate on a 2-year fixed mortgage at 75% loan-to-value", "boe", "IUMBV34"],
  [UK, /\b(?:3|three)[- ]?y/, "The average UK rate on a 3-year fixed mortgage at 75% loan-to-value", "boe", "IUMBV37"],
  [UK, /\b(?:10|ten)[- ]?y/, "The average UK rate on a 10-year fixed mortgage at 75% loan-to-value", "boe", "IUMBV45"],
  [UK, /./, "The average UK rate on a 5-year fixed mortgage at 75% loan-to-value", "boe", "IUMBV42"],
];
const CENTRAL_BANKS = [
  [/bank of england|\bboe\b|\buk\b|united kingdom|britain|british/, "The Bank of England's Bank Rate", "boe", "IUDBEDR"],
  [/bank of canada|\bboc\b|canad/, "The Bank of Canada's target for the overnight rate", "boc", "V39079"],
  [/\becb\b|european central bank|euro ?(?:area|zone)/, "The ECB's deposit facility rate", "ecb", "FM.D.U2.EUR.4F.KR.DFR.LEV", "ECBDFR"],
];
const BANK_NAMES = { "bank of japan": "JP", boj: "JP", "reserve bank of australia": "AU", rba: "AU", "reserve bank of new zealand": "NZ", rbnz: "NZ", "swiss national bank": "CH", snb: "CH", riksbank: "SE", "norges bank": "NO", "danmarks nationalbank": "DK", "reserve bank of india": "IN", rbi: "IN", "people's bank of china": "CN", pboc: "CN", "bank of korea": "KR", "banco central do brasil": "BR", selic: "BR", banxico: "MX", "bank of mexico": "MX", "south african reserve bank": "ZA", sarb: "ZA", "bank of russia": "RU", "bank of israel": "IL", "bank indonesia": "ID", "bank of thailand": "TH", "hong kong monetary authority": "HK", "national bank of poland": "PL", "czech national bank": "CZ", "magyar nemzeti bank": "HU" };
const POLICY = /\b(?:policy|repo|cash|base|bank|key|benchmark|official|target|central bank|interest|call|selic|overnight)\s+(?:interest\s+)?rate\b|\bselic\b|\bpolicy\b/;
const WORLD = [
  [/\breal\b/, "The real interest rate", "FR.INR.RINR"],
  [/\bspread\b/, "The gap between lending and deposit rates", "FR.INR.LNDP"],
  [/\bdeposit\b/, "The average bank deposit interest rate", "FR.INR.DPST"],
  [/\blending\b|\bloans?\b|\bborrow\w*\b/, "The average bank lending interest rate", "FR.INR.LEND"],
];
const EURO_LOANS = [
  [/house|home|mortgage|housing/, "The average bank rate on new home loans", "B.A2C.AM.R.A.2250.EUR.N"],
  [/consumption|consumer/, "The average bank rate on new consumer loans", "B.A2B.A.R.A.2250.EUR.N"],
  [/business|corporat|compan|firm/, "The average bank rate on new business loans", "B.A2A.A.R.A.2240.EUR.N"],
];
const EURO = new Set("AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK".split(" "));
// What a US daily rate is called in FRED, for averages over a month or a year.
const AVERAGES = { prime: "DPRIME", effr: "DFF", sofr: "SOFR", obfr: "OBFR", discount: "DPCREDIT", pmms30: "MORTGAGE30US", pmms15: "MORTGAGE15US", target_upper: "DFEDTARU", target_lower: "DFEDTARL" };

const month = (iso) => iso.slice(0, 7);
const cells = (line) => line.split(",").map((cell) => cell.replace(/"/g, "").trim());
const rate = (cell) => (/^-?\d*\.?\d+$/.test(cell ?? "") ? Number(cell) : NaN);
const sane = (value) => Number.isFinite(value) && value > -20 && value < 400;

function placeIn(text) {
  const bank = Object.keys(BANK_NAMES).find((name) => new RegExp(`\\b${name}\\b`).test(text));
  if (bank) return { code: BANK_NAMES[bank], name: countryName(BANK_NAMES[bank]) };
  if (/\buk\b|\bbritain\b|\bengland\b/.test(text)) return { code: "GB", name: countryName("GB") };
  const words = plain(text).split(/[^\p{L}'.-]+/u).filter(Boolean);
  for (let size = Math.min(5, words.length); size > 0; size -= 1) {
    for (let i = 0; i + size <= words.length; i += 1) {
      const phrase = words.slice(i, i + size).join(" ").replace(/[.']s?$/, "");
      if (phrase.length < 4) continue;
      const found = findCountry(phrase);
      if (found) return { code: found, name: countryName(found) };
    }
  }
  return null;
}

// Map words to a series that the main list doesn't have, or return null.
export function matchMore(text) {
  const inUs = /\b(?:us|u\.s\.?|united states|american?|fed(?:eral reserve)?)\b/.test(text);
  if (/mortgage|home loan/.test(text)) {
    for (const [where, term, title, from, id] of PLACED) if (where.test(text) && term.test(text)) return { title, from, id };
  }
  for (const [pattern, title, from, id, spare] of NAMED) if (pattern.test(text)) return { title, from, id, spare };
  const place = placeIn(text);
  if (place && !inUs && EURO.has(place.code)) {
    const loan = EURO_LOANS.find(([pattern]) => pattern.test(text));
    if (loan) return { title: `${loan[1]} in ${place.name}`, from: "ecb", id: `MIR.M.${place.code}.${loan[2]}` };
  }
  if (POLICY.test(text) && !/\b(?:lending|deposit|real)\b/.test(text)) {
    const bank = CENTRAL_BANKS.find(([pattern]) => pattern.test(text));
    if (bank) return { title: bank[1], from: bank[2], id: bank[3], spare: bank[4] };
    if (place && !inUs) return EURO.has(place.code) ? { title: CENTRAL_BANKS[2][1], from: "ecb", id: CENTRAL_BANKS[2][3], spare: CENTRAL_BANKS[2][4] } : { title: `The central bank policy rate in ${place.name}`, from: "bis", id: place.code };
  }
  if (place) {
    const measure = WORLD.find(([pattern]) => pattern.test(text));
    if (measure) return { title: `${measure[1]} in ${place.name}`, from: "world", id: measure[2], country: place.code };
  }
  return null;
}

// Dated rows from one publisher, oldest first.
const READ = {
  async fred(id, { from, to, average }) {
    const params = new URLSearchParams({ id, cosd: from, coed: to, ...(average ? { fq: average, fam: "avg" } : {}) });
    const text = await whenFree(async () => {
      const { text: file } = await fetchText(`https://${FRED}/graph/fredgraph.csv?${params}`, { name: "FRED", hosts: [FRED] });
      if (!/^observation_date,/i.test(file)) throw unavailable("FRED sent an unreadable answer. Try again shortly.");
      return file;
    }, [400, 1500]);
    return text.trim().split(/\r?\n/).slice(1).map(cells).map(([date, value]) => [date, rate(value)]);
  },
  async ecb(id, { from, to }) {
    const [flow, ...key] = id.split(".");
    const params = new URLSearchParams({ startPeriod: month(from), endPeriod: to, format: "csvdata", detail: "dataonly" });
    if (!/^[MQ]/.test(key[0])) params.set("startPeriod", from);
    else params.set("endPeriod", month(to));
    const { status, text } = await fetchText(`https://${ECB}/service/data/${flow}/${key.join(".")}?${params}`, { name: "The ECB", hosts: [ECB], timeoutMs: 5000 });
    if (status === 404 || !text.trim()) return [];
    const [head, ...lines] = text.trim().split(/\r?\n/).map(cells);
    const [date, value] = [head.indexOf("TIME_PERIOD"), head.indexOf("OBS_VALUE")];
    if (date === -1 || value === -1) throw unavailable("The ECB's file has changed, so I can't read it safely.");
    return lines.map((line) => [line[date], rate(line[value])]);
  },
  async dbnomics(id, { from, to }) {
    const [flow, ...key] = id.split(".");
    const { status, data } = await whenFree(() => fetchJson(`https://${DBNOMICS}/v22/series/ECB/${flow}/${key.join(".")}?observations=1&facets=0&metadata=0`, { name: "DBnomics", hosts: [DBNOMICS] }), [1000, 3000]);
    const { period = [], value = [] } = (status === 404 ? null : data?.series?.docs?.[0]) ?? {};
    return period.map((day, i) => [day, typeof value[i] === "number" ? value[i] : NaN]).filter(([day]) => day >= from.slice(0, day.length) && day <= to);
  },
  async boe(id, { from, to }) {
    const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).replace("Sept", "Sep").replace(/ /g, "/");
    const params = new URLSearchParams({ "csv.x": "yes", Datefrom: day(from), Dateto: day(to), SeriesCodes: id, CSVF: "TN", UsingCodes: "Y", VPD: "Y", VFD: "N" });
    const { text } = await whenFree(() => fetchText(`https://${BOE}/boeapps/database/_iadb-fromshowcolumns.asp?${params}`, { name: "The Bank of England", hosts: [BOE] }), [1000, 3000, 6000]);
    if (!/^DATE,/i.test(text)) return [];
    return text.trim().split(/\r?\n/).slice(1).map(cells).map(([date, value]) => [new Date(`${date} UTC`).toISOString().slice(0, 10), rate(value)]);
  },
  async boc(id, { from, to }) {
    const { status, data } = await fetchJson(`https://${BOC}/valet/observations/${id}/json?start_date=${from}&end_date=${to}`, { name: "The Bank of Canada", hosts: [BOC] });
    if (status === 404) return [];
    return (data?.observations ?? []).map((row) => [row.d, rate(row[id]?.v)]);
  },
  async bis(id, { from, to }) {
    const { status, text } = await whenFree(() => fetchText(`https://${BIS}/api/v1/data/WS_CBPOL/D.${id}/all?startPeriod=${from}&endPeriod=${to}&detail=dataonly&format=csv`, { name: "The Bank for International Settlements", hosts: [BIS] }), [500]);
    if (status === 404 || !text.trim()) return [];
    const [head, ...lines] = text.trim().split(/\r?\n/).map(cells);
    const [date, value] = [head.indexOf("TIME_PERIOD"), head.indexOf("OBS_VALUE")];
    if (date === -1 || value === -1) throw unavailable("The BIS file has changed, so I can't read it safely.");
    return lines.map((line) => [line[date], rate(line[value])]);
  },
};
const PUBLISHERS = { dbnomics: "European Central Bank, through DBnomics", fred: "FRED, Federal Reserve Bank of St. Louis", ecb: "European Central Bank", boe: "Bank of England", boc: "Bank of Canada", bis: "Bank for International Settlements", world: "World Bank" };
const LOOK_BACK_DAYS = { dbnomics: 150, fred: 250, ecb: 150, boe: 120, boc: 60, bis: 120 };

const QUARTERS = { Q1: "first", Q2: "second", Q3: "third", Q4: "fourth" };
const niceDate = (iso) => (/-Q/.test(iso) ? `the ${QUARTERS[iso.slice(5)]} quarter of ${iso.slice(0, 4)}` : iso.length === 4 ? iso : new Date(`${iso.length === 7 ? `${iso}-01` : iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", ...(iso.length === 7 ? {} : { day: "numeric" }), year: "numeric", timeZone: "UTC" }));

function result(series, title, from, found, note = "") {
  const shown = found.value.toFixed(Math.max(2, Math.min(4, (String(found.value).split(".")[1] ?? "").length)));
  return {
    rate_pct: Number(found.value.toFixed(6)), unit: "percent", basis_points: Number((found.value * 100).toFixed(2)), series, period: found.period, as_of: found.date, source: PUBLISHERS[from],
    answer: `${shown}%. ${title} was ${shown}% (${Number((found.value * 100).toFixed(2))} basis points) ${found.period === "average" ? "on average in" : "for"} ${niceDate(found.date)}, from ${PUBLISHERS[from]}.${note}`,
  };
}

async function worldBank({ id, country, title }, year, now) {
  const last = new Date(now).getUTCFullYear();
  const { data } = await fetchJson(`https://${WORLD_BANK}/v2/country/${country}/indicator/${id}?format=json&per_page=80&date=${year ?? last - 25}:${year ?? last}`, { name: "The World Bank", hosts: [WORLD_BANK], timeoutMs: 9000 });
  const row = (data?.[1] ?? []).filter((item) => Number.isFinite(item?.value)).sort((a, b) => b.date - a.date)[0];
  if (!row) throw notFound(`The World Bank publishes no such figure for ${countryName(country)}${year ? ` in ${year}` : ""}.`);
  return result(`${id}.${country}`, title, "world", { value: Number(row.value.toFixed(4)), date: row.date, period: "annual" });
}

// The latest value, or the one for a day, a month or a year.
export async function quoteMore(match, when, now = Date.now()) {
  try {
    return await quoteFrom(match, when, now);
  } catch (error) {
    if (error.status !== 503) throw error;
    const spare = match.spare ? { from: "fred", id: match.spare } : { ecb: { from: "dbnomics", id: match.id }, boe: match.id === "IUDBEDR" ? { from: "bis", id: "GB" } : null, bis: { from: "fred", id: `IRSTCI01${match.id}M156N`, title: match.title.replace("The central bank policy rate", "The overnight interbank rate, which follows the policy rate,") } }[match.from];
    if (!spare) throw error;
    return quoteFrom({ title: match.title, ...spare }, when, now).catch(() => { throw error; });
  }
}

async function quoteFrom(match, { date, month: inMonth, year }, now) {
  if (match.from === "world") return worldBank(match, (year ?? inMonth ?? date)?.slice(0, 4), now);
  const today = new Date(now).toISOString().slice(0, 10);
  const { title, from, id } = match;
  if (year || inMonth) {
    const [start, end] = year ? spanOf(year) : [`${inMonth}-01`, lastDayOf(inMonth)];
    const rows = (await READ[from](id, { from: start, to: end > today ? today : end })).filter(([day, value]) => sane(value) && day >= start.slice(0, day.length) && day <= end);
    if (rows.length === 0) throw notFound(`${PUBLISHERS[from]} has no value of that rate for ${niceDate(year ?? inMonth)}.`);
    const mean = rows.reduce((sum, [, value]) => sum + value, 0) / rows.length;
    return result(id, title, from, { value: Number(mean.toFixed(4)), date: year ?? inMonth, period: rows.length > 1 ? "average" : "period" }, end > today ? " That covers the days published so far." : "");
  }
  const until = date ?? today;
  const rows = (await READ[from](id, { from: addDays(until, -LOOK_BACK_DAYS[from]), to: until })).filter(([, value]) => sane(value)).sort(([a], [b]) => a.localeCompare(b));
  const [day, value] = rows.at(-1) ?? [];
  if (!day) throw notFound(`${PUBLISHERS[from]} has no value of that rate ${date ? `by ${niceDate(date)}` : "in recent months"}.`);
  const old = !date && now - Date.parse(day) > LOOK_BACK_DAYS[from] * DAY_MS;
  if (old) throw notFound(`${PUBLISHERS[from]} last published that rate for ${niceDate(day)}.`);
  return result(id, title, from, { value, date: day, period: day.length === 7 ? "monthly" : "published value" }, date && day !== date && day.length === 10 ? ` That is the last value published by ${niceDate(date)}.` : "");
}

// A month's or a year's average of a rate that the main list has by day.
export function averageOf(series, title) {
  const tenor = series.match(/^(cmt|tips)_(\d+)-(month|year)$/);
  const id = tenor ? `${tenor[1] === "tips" ? "DFII" : "DGS"}${tenor[2]}${tenor[3] === "month" ? "MO" : ""}` : AVERAGES[series];
  if (!id) throw notCovered("I have no monthly or yearly average for that rate.");
  return { title, from: "fred", id };
}
