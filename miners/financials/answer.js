import { badInput, notFound, unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson } from "../../lib/upstream.js";
import { factsBox, pagesOn } from "../../lib/results.js";
import { findCompany } from "../filings/sources.js";
import { share } from "../stocks/share.js";
import { CRYPTO, coinFigures, coinNamed, coinsIn, topCoins, wholeMarket } from "./coins.js";
import { METRICS, RATIOS } from "./metrics.js";
import { metricOf, read } from "./reports.js";

const SCALE = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, mm: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, tn: 1e12, trillion: 1e12 };
const FIGURE = "-?\\$?\\s?\\d[\\d,]*(?:\\.\\d+)?\\s*(?:thousand|million|billion|trillion|mn|bn|tn|mm|k|m|b|t)?\\b";
const amountOf = (text) => { const [, figure, unit] = text.replace(/[$\s](?=\d)/g, "").replaceAll(",", "").match(/(-?\d+(?:\.\d+)?)\s*([a-z]+)?/i) ?? []; return figure ? Number(figure) * (SCALE[unit?.toLowerCase()] ?? 1) : null; };
const SIGN = { USD: "$", EUR: "€", GBP: "£", JPY: "¥", CNY: "CN¥", INR: "₹" };
export function money(value, currency = "USD") {
  const size = Math.abs(value);
  const [unit, word] = size >= 1e12 ? [1e12, " trillion"] : size >= 1e9 ? [1e9, " billion"] : size >= 1e6 ? [1e6, " million"] : [1, ""];
  const places = unit === 1 ? (size < 0.01 && size > 0 ? 8 : size < 1 ? 4 : 2) : 2;
  const text = (size / unit).toLocaleString("en-US", { minimumFractionDigits: unit === 1 && size >= 1 ? 2 : 0, maximumFractionDigits: places });
  return `${value < 0 ? "-" : ""}${SIGN[currency] ?? `${currency} `}${text}${word}`;
}
const count = (value) => (value >= 1e9 ? `${(value / 1e9).toFixed(2)} billion` : value >= 1e6 ? `${(value / 1e6).toFixed(2)} million` : Math.round(value).toLocaleString("en-US"));
const percent = (value) => `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
const longDay = (iso) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const say = (value, unit, currency) => (unit === "%" ? percent(value) : unit === "x" ? value.toLocaleString("en-US", { maximumFractionDigits: 2 }) : unit === "n" ? count(value) : money(value, currency));
const cap = (text) => text[0].toUpperCase() + text.slice(1);
const own = (name) => (/['’]s$/.test(name) ? name : `${name}${/s$/i.test(name) ? "'" : "'s"}`);
const listed = (parts) => (parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]);

// The period asked for: years, a quarter, the last twelve months or the newest report.
export function periodIn(text) {
  const years = [...new Set([...text.matchAll(/\b(?:fy|fiscal(?: year)?)?\s?['’]?((?:19|20)\d{2})\b/gi)].map(([, year]) => Number(year)).filter((year) => year > 1992 && year < 2100))];
  for (const [, two] of text.matchAll(/\bfy\s?['’]?(\d{2})\b(?!\d)/gi)) years.push(2000 + Number(two));
  const nth = text.match(/\bq([1-4])\b|\b(first|second|third|fourth|1st|2nd|3rd|4th)[- ](?:fiscal[- ])?quarter\b/i);
  const quarter = nth ? (nth[1] ? Number(nth[1]) : { first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4 }[nth[2].toLowerCase()]) : null;
  return { years: years.sort((a, b) => a - b), quarter, recent: !years.length && /\b(?:latest|last|most recent|recent|this|past) (?:reported |fiscal )?quarter\b|\bquarterly\b/i.test(text), trailing: /\b(?:ttm|trailing(?: twelve| 12)?|last twelve months|last four quarters)\b/i.test(text) };
}

// Every figure the text names, the longest wording first, so that "gross margin" isn't read as "margin".
export function figuresAsked(text) {
  const all = [...Object.entries(RATIOS).map(([key, one]) => ({ key, ratio: true, ...one })), ...Object.entries(METRICS).map(([key, one]) => ({ key, ...one }))];
  const hits = [];
  let left = text;
  for (const one of all.map((entry) => ({ ...entry, match: text.match(entry.words) })).filter(({ match }) => match).sort((a, b) => b.match[0].length - a.match[0].length)) {
    const again = left.match(one.words);
    if (!again) continue;
    hits.push({ ...one, at: again.index });
    left = left.slice(0, again.index) + "·".repeat(again[0].length) + left.slice(again.index + again[0].length);
  }
  return hits.sort((a, b) => a.at - b.at);
}

// Figures that the question itself gives, such as "net income of $12 million".
const WORDS = { ...Object.fromEntries(Object.entries(METRICS).map(([key, { words }]) => [key, words.source])), price: "\\b(?:(?:share|stock) price|price per share|price|trad(?:es|ing) at|shares? (?:trade|sell|cost)s? (?:at|for)?)\\b", debt: "\\b(?:total |long[- ]term )?debts?\\b", eps: "\\b(?:eps|earnings per share)\\b", net: "\\b(?:net (?:income|profits?|earnings))\\b", shares: "\\b(?:shares? (?:outstanding|in issue)|outstanding shares|shares)\\b", dividend: "\\bdividends?(?: per share)?\\b" };
export function givenIn(text) {
  const found = {};
  const said = text.replace(/\b(?:19|20)\d{2}\b/g, "    ");
  for (const [key, words] of Object.entries(WORDS)) {
    const after = said.match(new RegExp(`(?:${words})(?:[^\\d$.;?!,]|,(?!\\s*(?:and|with)))|\\.(?=\\d)){0,24}?(${FIGURE})(?!\\s*%)`.replace("))|", ")|"), "i"));
    const before = said.match(new RegExp(`(${FIGURE})\\s*(?:in |of |as |a year in |annual |yearly |per )?(?:${words})`, "i"));
    const text1 = (key === "shares" || key === "debt" || key === "equity" || key === "cash" ? before ?? after : after ?? before)?.[1];
    if (text1 && amountOf(text1) !== null) found[key] = amountOf(text1);
  }
  return found;
}

const LEAD = /\b(?:what|which|who|how|much|many|is|was|were|are|did|does|do|has|have|the|of|for|in|at|on|its|current|currently|latest|please|tell|me|give|show|compare|between|and|or|versus|vs|company|stock|shares?|ticker|reported|report|annual|yearly|quarterly|quarter|fiscal|year|confirm|verify|check|true|that|it|than|more|less|higher|lower|bigger|larger|financials?|data|figures?|metrics?|fundamentals?|key|ratio|today|now|right|last|most|recent)\b/gi;
async function companiesIn(asset, question) {
  const bare = (text) => text.replace(/\((?!(?:NYSE|NASDAQ|[A-Z.]{1,6})\b)[^)]*\)/gi, " ").replace(/\b(?:stock|shares?|equity|financials?|fundamentals?|key metrics|market cap(?:itali[sz]ation)?|revenue|p\/e ratio|ticker)\b/gi, " ").replace(/['’]s\b/g, " ").replace(/\b(?:fy|fiscal)?\s?(?:19|20)\d{2}\b|\bq[1-4]\b/gi, " ").replace(/\s+/g, " ").trim();
  const whole = bare(asset);
  const parts = whole.split(/\s+(?:vs\.?|versus|and|&|or|against|compared (?:to|with))\s+|\s*[,;\/]\s*(?:and\s+)?/i).map((one) => one.trim()).filter((one) => one.length > 0);
  const tried = parts.length > 1 && !/\b(?:johnson|procter|at)\b/i.test(whole) ? parts : [whole];
  const found = [];
  const add = (one) => { if (one && !found.some(({ cik }) => cik === one.cik)) found.push(one); };
  const raw = tried.length === 1 ? asset.replace(/[?.]+$/, "").trim() : "";
  for (const name of tried.slice(0, 5)) if (name.split(" ").length <= 6) add((/['’]s$/i.test(raw) && raw.split(" ").length < 3 ? await findCompany(raw).catch(() => null) : null) ?? await findCompany(name).catch(() => null));
  // The question can name a second company, or the only one.
  if (question && (found.length === 0 || /\b(?:compare|versus|vs|than|or|between|both|which)\b/i.test(question))) {
    const names = [...question.matchAll(/\$?\b[A-Z][\w&.'’-]*(?:\s+(?:&\s+|of\s+|and\s+(?=(?:Johnson|Gamble|Co)\b))?[A-Z][\w&.'’-]*){0,3}/g)].map(([name]) => name.replace(/['’]s$/, "").replace(/[.,]$/, "")).map((name) => name.replace(LEAD, " ").replace(/\s+/g, " ").trim()).filter((name) => name.length > 1 && !/^(?:Q[1-4]|FY\d*|EPS|EBITDA|CEO|SEC|USD|US|ROE|ROA|TTM|PE|P\/E|EV|FCF|GAAP|IPO|ETF|January|February|March|April|May|June|July|August|September|October|November|December)$/i.test(name));
    for (const name of names.slice(0, 5)) add(await findCompany(name).catch(() => null));
  }
  return found.slice(0, 4);
}

// Chainlink's price where there is a feed, and otherwise the tokenized share that trades on Kraken.
const KRAKEN = "api.kraken.com";
async function priceOf(ticker) {
  const fed = await share({ ticker }).catch(() => null);
  if (fed) return { price: fed.price_usd, at: fed.updated_at, from: "Chainlink's share price" };
  const { data } = await fetchJson(`https://${KRAKEN}/0/public/Ticker?${new URLSearchParams({ pair: `${ticker.replace("-", ".")}xUSD`, asset_class: "tokenized_asset" })}`, { hosts: [KRAKEN], name: "Kraken", timeoutMs: 6000, cf: edgeCache(60) }).catch(() => ({ data: null }));
  const [row] = Object.values(data?.result ?? {});
  const price = Number(row?.c?.[0]);
  return price > 0 ? { price, at: new Date().toISOString(), from: "the price of its tokenized share on Kraken" } : null;
}
const KNOWN = { AAPL: "Apple", GOOGL: "Alphabet", GOOG: "Alphabet", JPM: "JPMorgan Chase", KO: "Coca-Cola", AMD: "AMD", IBM: "IBM", HD: "Home Depot", F: "Ford", TM: "Toyota", COST: "Costco", GM: "General Motors", GE: "GE Aerospace", MCD: "McDonald's", XOM: "ExxonMobil", JNJ: "Johnson & Johnson", PG: "Procter & Gamble", BAC: "Bank of America", WFC: "Wells Fargo", PEP: "PepsiCo", UPS: "UPS", FDX: "FedEx", DIS: "Disney", NVDA: "Nvidia", TSM: "TSMC", META: "Meta", AMZN: "Amazon", LLY: "Eli Lilly", MRK: "Merck", ORCL: "Oracle", CRM: "Salesforce", LOW: "Lowe's", DAL: "Delta Air Lines", KR: "Kroger", GS: "Goldman Sachs", MS: "Morgan Stanley", C: "Citigroup", AXP: "American Express", HON: "Honeywell", CAT: "Caterpillar", UNP: "Union Pacific", TGT: "Target", SBUX: "Starbucks", NKE: "Nike", LMT: "Lockheed Martin", RTX: "RTX", CVX: "Chevron", COP: "ConocoPhillips", CSCO: "Cisco", PYPL: "PayPal", EBAY: "eBay", T: "AT&T" };
const nameOf = ({ ticker, entity }) => KNOWN[ticker] ?? entity.replace(/,? (?:& co|inc|corp|corporation|co|ltd|plc|n\.?v|s\.?a|company)\.?(?:\s*\/.*)?$/i, "").replace(/^[^a-z]{5,}$/, (all) => all.replace(/\b([A-Z])([A-Z]+)\b/g, (_, a, b) => a + b.toLowerCase()));

// A figure that a company doesn't file under a tag of its own can come from two that it does.
const DERIVED = { gross: ["revenue", "cost", (a, b) => a - b], liabilities: ["assets", "equity", (a, b) => a - b], pretax: ["net", "tax", (a, b) => a + b] };
async function reportedFor(company, key, period) {
  const found = await metricOf(company, key, period);
  const row = found && read(found, period);
  if (row) return { found, row };
  if (key === "shares") return reportedFor(company, "averageShares", period.year ? period : { recent: true });
  const [one, two, work] = DERIVED[key] ?? [];
  if (!one) return null;
  const [a, b] = await Promise.all([metricOf(company, one, period), metricOf(company, two, period)]);
  const [x, y] = [a && read(a, period), b && read(b, period)];
  return x && y && x.end === y.end ? { found: { ...a, worked: key }, row: { ...x, val: work(x.val, y.val) } } : null;
}

// One figure for one company over one period, with what it was worked out from.
async function figure(company, one, period, given) {
  const name = nameOf(company);
  if (!one.ratio) {
    const got = await reportedFor(company, one.key, period);
    if (!got) return { name, missing: one.label };
    const { found, row } = got;
    const before = found.worked ? null : found.kind !== "point" && !period.quarter && !period.recent && row.fy ? read(found, { year: row.fy - 1 }) : period.quarter ? read(found, { year: period.year - 1, quarter: period.quarter }) : null;
    return { name, value: row.val, unit: one.key === "shares" ? "n" : "$", currency: found.currency, end: row.end, of: row.of, before: before?.val ?? null, key: one.key, label: one.label };
  }
  const needs = one.needs.filter((need) => need !== "price");
  const priced = one.needs.includes("price");
  const wanted = period.year ? period : priced ? { trailing: true } : {};
  const parts = Object.fromEntries(await Promise.all(needs.map(async (need) => {
    const got = await reportedFor(company, need, wanted);
    return [need, got ? { val: got.row.val, end: got.row.end, of: got.row.of, currency: got.found.currency } : null];
  })));
  // Few companies without inventory or debt say so.
  for (const need of ["inventory"]) if (need in parts && !parts[need]) parts[need] = { val: 0 };
  // Year-end balances beside a year's flows, when no year was named.
  // Some file no single figure for debt, so all that they owe stands in for it.
  if (one.key === "debtEquity" && !parts.debt) {
    const owed = await reportedFor(company, "liabilities", wanted);
    if (owed && parts.equity) return { name, value: owed.row.val / parts.equity.val, unit: "x", currency: parts.equity.currency, end: owed.row.end, of: owed.row.of, key: one.key, label: "liabilities-to-equity ratio", how: "total liabilities divided by shareholders' equity, since it files no single figure for debt", parts, values: { liabilities: owed.row.val, equity: parts.equity.val } };
  }
  const absent = needs.filter((need) => !parts[need]);
  const quote = priced ? (given?.price ? { price: given.price, at: null } : await priceOf(company.ticker)) : null;
  if (absent.length || (priced && !quote)) return { name, missing: one.label, absent, unpriced: priced && !quote, parts, company };
  const values = { ...Object.fromEntries(needs.map((need) => [need, parts[need].val])), ...(quote ? { price: quote.price } : {}) };
  const value = one.work(values);
  if (!Number.isFinite(value)) return { name, missing: one.label };
  const flow = needs.map((need) => parts[need]).find((part) => part.of && !/at the/.test(part.of)) ?? parts[needs[0]];
  return { name, value, unit: one.unit, currency: parts[needs[0]]?.currency ?? "USD", end: quote?.at ?? flow.end, of: quote ? null : flow.of, quote, parts, values, key: one.key, label: one.label, how: one.how };
}

const PARTS = { price: "a share price of", shares: "shares", net: "net income of", revenue: "revenue of", eps: "earnings per share of" };
const worked = ({ values, parts, quote, currency }) => listed(Object.entries(values).map(([need, value]) => (need === "shares" ? `${count(value)} shares` : `${PARTS[need] ?? `${METRICS[need].label} of`} ${money(value, currency)}${need === "eps" && quote && parts.eps?.of ? ` for ${parts.eps.of}` : ""}`)));

function sentence(got) {
  const { name, value, unit, currency, label, of, end, before, how, quote } = got;
  const verb = /^(?:.*(?:assets|liabilities|buybacks|costs|shares|expenses|equivalents)|diluted earnings per share|dividends.*)$/.test(label) && !/return on/.test(label) ? (quote || /at the last/.test(of ?? "") ? "are" : "were") : quote || /at the last/.test(of ?? "") ? "is" : "was";
  const change = before && (before > 0 ? value < 0 : true) && unit === "$" ? `, against ${money(before, currency)} a year before` : before && before > 0 && unit === "$" ? `, ${value >= before ? "up" : "down"} ${percent(Math.abs((value / before - 1) * 100))} from ${money(before, currency)} a year before` : "";
  const loss = label === "net income" && value < 0 ? ", a net loss" : "";
  const when = quote ? "" : of ? ` ${/^at the/.test(of) ? of : `for ${of}`}${end ? ` (${/^at the/.test(of) ? "" : "period ending "}${longDay(end)})` : ""}` : "";
  return `${own(name)} ${label} ${verb} ${say(value, unit, currency)}${loss}${when}${change}.${how ? ` That is ${how}: ${worked(got)}.` : ""}`;
}

// A yes or no first, when the question asks for one.
function verdict(question, got, more = []) {
  const claim = /^\W*(?:please )?(?:verify|confirm|check (?:that|if|whether)|true or false|is it true|fact[- ]?check)\b|\b(?:right|correct|true)\s*\?/i.test(question);
  if (!claim && !/^\W*(?:did|do|does|was|were|is|has|have|are)\b/i.test(question)) return "";
  const { value, before, unit } = got;
  const bar = question.match(new RegExp(`\\b(over|above|more than|exceed\\w*|greater than|higher than|top(?:ped)?|surpass\\w*|at least|under|below|less than|lower than|fewer than|at most)\\s+(${FIGURE})(\\s*%)?`, "i"));
  if (bar) { const limit = amountOf(bar[2]); const up = !/under|below|less|lower|fewer|most/i.test(bar[1]); return (up ? value > limit || (/least/i.test(bar[1]) && value >= limit) : value < limit) ? "Yes. " : "No. "; }
  if (/\b(?:grow|grew|grown|increase\w*|rise|rose|risen|higher than (?:the )?(?:year|previous|last))\b/i.test(question) && before !== null && before !== undefined) return value > before ? "Yes. " : "No. ";
  if (/\b(?:fall|fell|fallen|declin\w*|decreas\w*|drop\w*|shr[aiu]nk)\b/i.test(question) && before) return value < before ? "Yes. " : "No. ";
  if (/\blos\w+ less\b/i.test(question) && before !== null && before !== undefined) return value > before ? "Yes. " : "No. ";
  if (/\blos\w+ more\b/i.test(question) && before !== null && before !== undefined) return value < before ? "Yes. " : "No. ";
  if (/\blos\w+ (?:any )?money\b/i.test(question)) return value < 0 ? "Yes. " : "No. ";
  if (/\bprofitable\b|\bmake (?:a |any )?(?:profit|money)\b/i.test(question)) return value > 0 ? "Yes. " : "No. ";
  if (more.length) return "";
  const stated = [...question.replace(/\b(?:19|20)\d{2}\b/g, " ").matchAll(new RegExp(FIGURE, "gi"))].map(([one]) => amountOf(one)).filter((one) => one !== null && (unit !== "$" || one > 1000 || Math.abs(value) < 5000));
  if (claim || stated.length) { if (!stated.length) return ""; const near = stated.some((one) => Math.abs(one - value) <= Math.abs(value) * 0.02); return near ? "Yes. " : "No. "; }
  return "";
}

const out = (got, answer, extra = {}) => ({ asset: got.name, market_cap_usd: got.key === "marketCap" ? Math.round(got.value) : null, volume_24h_usd: null, metrics: got.value === undefined ? null : `${got.label}: ${say(got.value, got.unit, got.currency)}`, as_of: got.end ?? null, sources: ["SEC EDGAR company facts", ...(got.quote?.at ? [/Kraken/.test(got.quote.from) ? "Kraken" : "Chainlink"] : [])], answer, ...extra });

// A sum on figures that the question gives.
function fromGiven(text, asked) {
  const change = text.match(new RegExp(`\\bfrom (${FIGURE})(?: (?:in|a year)[^$\\d]{0,12}(?:19|20)?\\d{0,4})?,? to (${FIGURE})`, "i"));
  const [a, b] = change && ![change[1], change[2]].every((one) => /^\s*(?:19|20)\d{2}\s*$/.test(one)) ? [amountOf(change[1]), amountOf(change[2])] : [];
  const years = text.match(/\bover (\d+|two|three|four|five|ten) years\b/i)?.[1];
  if (a && b && /\b(?:grow\w*|growth|increase|change|cagr|percent\w*|rate|%|how much)\b/i.test(text)) {
    const n = years ? Number(years) || { two: 2, three: 3, four: 4, five: 5, ten: 10 }[years.toLowerCase()] : 1;
    const total = (b / a - 1) * 100;
    const yearly = n > 1 ? ((b / a) ** (1 / n) - 1) * 100 : null;
    return { asset: null, market_cap_usd: null, volume_24h_usd: null, metrics: `${yearly === null ? "growth" : "CAGR"}: ${percent(yearly ?? total)}`, as_of: null, answer: yearly !== null && /\bcagr|compound|annual\w*|a year|per year\b/i.test(text) ? `The compound growth rate is ${percent(yearly)} a year. ${money(a)} grew to ${money(b)} over ${n} years, ${percent(total)} in all.` : `The change is ${percent(total)}: ${money(b)} less ${money(a)} is ${money(b - a)}, divided by ${money(a)}.${yearly !== null ? ` That is ${percent(yearly)} a year, compounded over ${n} years.` : ""}` };
  }
  const given = givenIn(text);
  for (const one of asked.filter(({ ratio }) => ratio)) {
    const alt = one.key === "pe" && !("eps" in given) && given.net && given.shares ? { ...given, eps: given.net / given.shares } : given;
    const values = one.key === "marketCap" && given.price && given.shares ? given : alt;
    if (!one.needs.every((need) => need in values)) continue;
    const value = one.work(values);
    if (!Number.isFinite(value)) continue;
    const parts = one.needs.map((need) => (need === "shares" ? `${count(values.shares)} shares` : `${need === "price" ? "a share price of" : `${METRICS[need].label} of`} ${money(values[need])}`));
    return { asset: null, market_cap_usd: one.key === "marketCap" ? value : null, volume_24h_usd: null, metrics: `${one.label}: ${say(value, one.unit)}`, as_of: null, answer: `The ${one.label} is ${say(value, one.unit)}. That is ${one.how}: ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]}.` };
  }
  return null;
}

async function onCoins(coins, text, question) {
  const rows = await coinFigures(coins);
  const wants = { cap: RATIOS.marketCap.words.test(text) && !/\bfully diluted\b|\bfdv\b/i.test(text), diluted: /\bfully diluted\b|\bfdv\b/i.test(text), volume: /\bvolumes?\b|\bturnover\b|\btraded\b/i.test(text), supply: /\b(?:suppl(?:y|ies)|how many .{0,30}(?:exist|in circulation|are there))\b/i.test(text), price: /\bprices?\b|\btrading at\b|\bworth\b/i.test(text), change: /\b(?:change\w*|up or down|moved?|perform\w*|gain\w*|risen|fallen|rose|fell)\b/i.test(text), rank: /\brank\w*\b/i.test(text), share: /\bdominance\b|\bshare of\b/i.test(text), ratio: /\bvolume[- ]?(?:to|\/)[- ]?(?:market[- ]?)?cap\b|\bturnover ratio\b/i.test(text) };
  const market = wants.share ? await wholeMarket().catch(() => null) : null;
  const any = Object.values(wants).some(Boolean);
  const full = (row) => (row.most ?? row.total ?? row.supply) * row.price;
  const tell = (row) => {
    const bits = [];
    if (wants.ratio) bits.push(`a volume to market cap ratio of ${(row.volume / row.cap).toFixed(4)} (${percent((row.volume / row.cap) * 100)})`);
    if (wants.cap || !any || wants.ratio) bits.push(`a market cap of ${money(row.cap)}`);
    if (wants.diluted) bits.push(`a fully diluted value of ${money(full(row))}, at ${count(row.most ?? row.total ?? row.supply)} coins`);
    if (wants.volume || !any) bits.push(`${money(row.volume)} traded in the last 24 hours`);
    if (wants.price || !any || bits.length === 0) bits.push(`a price of ${money(row.price)}`);
    if (wants.supply) bits.push(`${count(row.supply)} ${row.symbol} in circulation${row.most ? ` out of at most ${count(row.most)}` : ", with no fixed maximum"}`);
    if (wants.change || !any) bits.push(`a price change of ${percent(row.day)} over 24 hours${wants.change ? ` and ${percent(row.week)} over 7 days` : ""}`);
    if (wants.rank || !any) bits.push(`rank ${row.rank} by market cap`);
    if (wants.share && market) bits.push(`${percent((row.cap / market.cap) * 100)} of the whole crypto market's ${money(market.cap)}`);
    return `${row.name} (${row.symbol}) has ${bits.length > 1 ? `${bits.slice(0, -1).join(", ")} and ${bits.at(-1)}` : bits[0]}.`;
  };
  const pick = (row) => (wants.volume && !wants.cap ? ["24-hour volume", row.volume] : wants.price && !wants.cap ? ["price", row.price] : wants.supply && !wants.cap ? ["circulating supply", row.supply] : ["market cap", row.cap]);
  const [first] = rows;
  let lead = "";
  if (rows.length > 1) {
    const [label] = pick(first);
    const order = [...rows].sort((a, b) => pick(b)[1] - pick(a)[1]);
    const show = (value) => (label === "circulating supply" ? count(value) : money(value));
    const said = new RegExp(`\\b${order[0].name.split(" ")[0]}\\b|\\b${order[0].symbol}\\b`, "i");
    const asks = question.match(/^\W*(?:is|does|has|did)\b(.*?)\b(?:bigger|larger|higher|more|greater|smaller|lower|less)\b/i);
    const right = asks ? said.test(asks[1]) !== /\b(?:smaller|lower|less)\b/i.test(asks[0]) : null;
    lead = `${right === null ? "" : right ? "Yes. " : "No. "}${order[0].name} has the ${/smallest|lowest/i.test(text) ? "larger" : "higher"} ${label}: ${show(pick(order[0])[1])} against ${order.slice(1).map((row) => `${show(pick(row)[1])} for ${row.name}`).join(" and ")}, ${(pick(order[0])[1] / pick(order[1])[1]).toFixed(1)} times as much. `;
  } else {
    const [label, value] = pick(first);
    lead = verdict(question, { value, unit: "$", before: wants.change ? 0 : null, label });
    if (wants.change && /^\W*(?:is|has|did)\b/i.test(question) && !lead) lead = (/\b(?:down|fallen|fell|lost)\b/i.test(question) ? first.day < 0 : first.day > 0) ? "Yes. " : "No. ";
  }
  if (rows.length === 1 && wants.change && /\b(?:gained or lost|up or down|risen or fallen|rise or fall)\b/i.test(question)) lead = `It ${first.day >= 0 ? "gained" : "lost"} ${percent(Math.abs(first.day))} over the last 24 hours. `;
  const at = new Date().toISOString();
  return { asset: rows.map(({ name }) => name).join(", "), market_cap_usd: first.cap, volume_24h_usd: first.volume, metrics: rows.map((row) => `${row.symbol}: price ${money(row.price)}, 24h change ${percent(row.day)}, circulating supply ${count(row.supply)}, rank ${row.rank}`).join("; "), as_of: at, sources: ["CoinLore"], answer: `${lead}${rows.map(tell).join(" ")} Read from CoinLore on ${longDay(at)} at ${at.slice(11, 16)} UTC.` };
}

async function onMarket(text) {
  const [market, list] = await Promise.all([wholeMarket(), topCoins()]);
  if (!market) throw unavailable("CoinLore did not answer. Try again shortly.");
  const at = new Date().toISOString();
  const many = Number(text.match(/\btop (\d{1,2})\b/i)?.[1] ?? 0);
  const ranked = many || /\b(?:largest|biggest|top)\b/i.test(text) ? await coinFigures(list.slice(0, Math.min(Math.max(many, 3), 10))) : [];
  return { asset: "Crypto market", market_cap_usd: market.cap, volume_24h_usd: market.volume, metrics: `Bitcoin dominance ${percent(market.bitcoin)}, Ether dominance ${percent(market.ether)}, market cap change over 24 hours ${percent(market.change)}`, as_of: at, sources: ["CoinLore"], answer: `${ranked.length ? `The largest by market cap: ${ranked.map((row, at) => `${at + 1}. ${row.name}, ${money(row.cap)}`).join("; ")}. ` : ""}The whole crypto market is worth ${money(market.cap)}, with ${money(market.volume)} traded in the last 24 hours. Bitcoin makes up ${percent(market.bitcoin)} of it and Ether ${percent(market.ether)}. The total moved ${percent(market.change)} in a day. Read from CoinLore on ${longDay(at)} at ${at.slice(11, 16)} UTC.` };
}

async function overview(company) {
  const name = nameOf(company);
  const asked = [{ key: "marketCap", ratio: true, ...RATIOS.marketCap }, { key: "revenue", ...METRICS.revenue }, { key: "net", ...METRICS.net }, { key: "eps", ...METRICS.eps }, { key: "pe", ratio: true, ...RATIOS.pe }, { key: "netMargin", ratio: true, ...RATIOS.netMargin }];
  const got = await Promise.all(asked.map((one) => figure(company, one, {}).catch(() => ({ missing: one.label }))));
  const known = got.filter(({ missing }) => !missing);
  if (!known.length) return null;
  const [worth, revenue, net, eps, pe, margin] = got.map((one) => (one.missing ? null : one));
  const year = revenue ?? net ?? eps;
  const parts = [worth && `a market cap of ${money(worth.value)} at $${worth.quote.price} a share`, revenue && `revenue of ${money(revenue.value, revenue.currency)}${revenue.before > 0 ? ` (${revenue.value >= revenue.before ? "up" : "down"} ${percent(Math.abs((revenue.value / revenue.before - 1) * 100))})` : ""}`, net && `net income of ${money(net.value, net.currency)}`, eps && `diluted earnings per share of ${money(eps.value, eps.currency)}`, margin && `a net margin of ${percent(margin.value)}`, pe && `a price-to-earnings ratio of ${say(pe.value, "x")}`].filter(Boolean);
  return { asset: name, market_cap_usd: worth ? Math.round(worth.value) : null, volume_24h_usd: null, metrics: known.map((one) => `${one.label}: ${say(one.value, one.unit, one.currency)}`).join("; "), as_of: worth?.end ?? year?.end ?? null, sources: ["SEC EDGAR company facts", ...(worth ? [/Kraken/.test(worth.quote.from) ? "Kraken" : "Chainlink"] : [])], answer: `${name} (${company.ticker}) has ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]}.${year?.of ? ` The yearly figures are for ${year.of}, which ended on ${longDay(year.end)}, from its reports to the SEC.` : ""}${worth ? "" : " I have no live share price for it, so no market cap."}` };
}

// A company that doesn't report to the SEC: the figures in the box on its encyclopedia page.
const sized = (text) => text.replace(/&nbsp;/g, " ").replace(/\b(\d{4,})(?:\.\d+)? (million|billion)\b/g, (_, figure, unit) => { const value = Number(figure) * SCALE[unit]; return value >= 1e12 ? `${(value / 1e12).toFixed(2)} trillion` : `${(value / 1e9).toFixed(2)} billion`; }).replace(/(\d)\s?B\b/g, "$1 billion").replace(/\s+\(/, " (");
const BOX = { revenue: "revenue", operating: "operating_income", net: "net_income", assets: "assets", equity: "equity" };
async function fromPage(name, asked, years) {
  let title = name.replace(/['’]s\b.*$/, "").trim();
  let box = await factsBox(title, { money: true }).catch(() => ({}));
  if (!box.revenue) { title = (await pagesOn(`${title} company`, 1).catch(() => []))[0]?.title ?? title; box = await factsBox(title, { money: true }).catch(() => ({})); }
  if (!box.revenue || !title.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").includes(name.toLowerCase().split(/\s+/)[0].replace(/['’]s$/, "").normalize("NFKD").replace(/[\u0300-\u036f]/g, ""))) return null;
  const keys = asked.length ? asked.flatMap((one) => (one.ratio ? one.needs : [one.key])).filter((key) => BOX[key]) : Object.keys(BOX);
  const rows = [...new Set(keys)].filter((key) => /\d/.test((box[BOX[key]] ?? "").replace(/\((?:FY )?(?:19|20)\d{2}\)/g, ""))).map((key) => [METRICS[key].label, sized(box[BOX[key]])]);
  if (!rows.length) return null;
  const old = years.length && !rows.some(([, text]) => text.includes(String(years.at(-1))));
  return { asset: title, market_cap_usd: null, volume_24h_usd: null, metrics: rows.map(([label, text]) => `${label}: ${text}`).join("; "), as_of: rows[0][1].match(/\b(?:19|20)\d{2}\b/)?.[0] ?? null, sources: ["Wikipedia"], answer: `${old ? `I have no figure for ${years.at(-1)}. The latest that I have: ` : ""}${rows.map(([label, text], at) => `${at ? cap(label) : `${own(title)} ${label}`} is ${text}`).join(". ")}. That is from its Wikipedia page, since I found no figure in SEC filings.` };
}

export async function financials({ asset = "", question = "" }) {
  const text = [question, asset && !question.toLowerCase().includes(asset.toLowerCase()) ? asset : ""].filter(Boolean).join("\n") || asset;
  if (!/[\p{L}\d]{2}/u.test(text)) throw badInput("Name a company, a token or a market, such as Apple, Bitcoin or the crypto market.");
  const ask = question || asset;
  const asked = figuresAsked(text.replace(asset && question && asset.length < 60 ? asset : "\u0000", (one) => (figuresAsked(one).length ? one : " ")));
  const sum = fromGiven(text, asked);
  if (sum) return sum;
  const named = asset.length <= 60 ? asset : "";
  // What a figure means, when no company or coin is named.
  const meaning = asked[0] && /\b(?:what (?:is|does|are)|define|explain|meaning of|how (?:is|do you|to) (?:calculate|work out|compute)\w*)\b/i.test(ask) && !/\b(?:its|their|right now|today)\b/i.test(ask) && (!named || figuresAsked(named).length);

  if (/\b(?:whole|total|entire|overall|global)\b.{0,20}\b(?:crypto\w*|market)\b|\bcrypto(?:currency)? market\b|\b(?:largest|biggest|top)\b.{0,20}\b(?:crypto\w*|coins?|tokens?)\b/i.test(text) && (!named || /\bmarket|crypto|\bcoins?\b|\btokens?\b/i.test(named))) return onMarket(text);
  const index = text.match(/\b(s&p ?500|dow jones|nasdaq(?:[- ](?:composite|100))?|russell 2000|ftse(?: 100)?|nikkei(?: 225)?|dax)\b/i)?.[1];
  if (index && !/\b(?:compan(?:y|ies)|member|part of|listed|inc)\b/i.test(text)) {
    const fund = /s&p/i.test(index) ? "SPY" : /nasdaq/i.test(index) ? "QQQ" : null;
    const quote = fund ? await priceOf(fund) : null;
    throw notFound(`The ${index} is an index, and I hold figures for single companies, coins and the crypto market.${quote ? ` ${fund}, the fund that follows it, trades at ${money(quote.price)}.` : ""}`);
  }
  const crypto = CRYPTO.test(text) || /\bvolume\b/i.test(text) || /^\s*(?:bitcoin|ethereum|solana|polkadot|cardano|litecoin)\b.*\bvs?\b/i.test(named);
  const coins = await coinsIn(named || text, { sure: crypto }).catch(() => []);
  const more = question && named && /\b(?:compare|versus|vs|than|or|and|between)\b/i.test(question) ? await coinsIn(question, { sure: crypto }).catch(() => []) : [];
  const all = [...coins, ...more.filter(({ id }) => !coins.some((one) => one.id === id))];
  if (all.length && !asked.some(({ key }) => ["revenue", "net", "eps", "pe", "gross", "assets", "debt"].includes(key))) return onCoins(all, text, ask);

  const companies = await companiesIn(named || text.slice(0, 60), question || text);
  if (!companies.length && all.length) return onCoins(all, text, ask);
  const coin = !companies.length && named ? await coinNamed(named).catch(() => null) : null;
  if (coin) return onCoins([coin], text, ask);
  if (!companies.length) {
    const page = !meaning && named ? await fromPage(named, asked, periodIn(text).years) : null;
    if (page) return page;
    if (meaning && !(await companiesIn(text.slice(0, 60), text)).length) { const one = asked[0]; return { asset: null, market_cap_usd: null, volume_24h_usd: null, metrics: one.label, as_of: null, answer: `${one.means}${one.how ? ` It is ${one.how}.` : ""}` }; }
    throw notFound(`I found no company filing with the SEC, and no coin, called ${(named || text).slice(0, 60)}.`);
  }
  const { years, quarter, recent, trailing } = periodIn(text);
  const period = { year: years.at(-1), quarter: years.length ? quarter : null, recent: recent || (quarter !== null && !years.length), trailing };
  let wanted = asked;
  if (/\bprofitable\b|\b(?:mak\w+|los\w+|lost|earn\w*) (?:a |any |less |more |much |so much )*(?:profit|money)\b/i.test(text) && (!wanted.length || /\blos\w+ (?:less|more|so much)? ?money\b/i.test(text))) wanted = [{ key: "net", ...METRICS.net }];
  if (/\b(?:growth|grow|grew)\b/i.test(text) && !wanted.length) wanted = [{ key: "revenue", ...METRICS.revenue }];
  if (!wanted.length) {
    if (companies.length === 1) { const told = await overview(companies[0]); if (told) return told; throw notFound(`I found no reported figures for ${nameOf(companies[0])}.`); }
    wanted = [{ key: "marketCap", ratio: true, ...RATIOS.marketCap }, { key: "revenue", ...METRICS.revenue }, { key: "net", ...METRICS.net }];
  }
  wanted = wanted.slice(0, companies.length > 1 ? 3 : 4);
  const given = givenIn(text);

  // One figure over several years.
  if (years.length > 1 && companies.length === 1 && !quarter) {
    const [one] = wanted;
    const from = years[0];
    const to = years.at(-1);
    const span = Array.from({ length: Math.min(to - from, 9) + 1 }, (_, step) => (step === Math.min(to - from, 9) ? to : from + step));
    const got = (await Promise.all((/\b(?:each|every|trend|history|over the years|year by year)\b/i.test(text) ? span : [from, to]).map((year) => figure(companies[0], one, { year }).then((row) => ({ ...row, year }))))).filter(({ missing }) => !missing);
    if (got.length > 1) {
      const [first, last] = [got[0], got.at(-1)];
      const total = (last.value / first.value - 1) * 100;
      const gap = last.year - first.year;
      const lead = verdict(ask, { ...last, before: first.value }, [1]);
      const moved = one.unit === "%" ? `a change of ${(last.value - first.value).toFixed(2)} percentage points` : first.value > 0 && last.value > 0 ? `${total >= 0 ? "a rise" : "a fall"} of ${percent(Math.abs(total))}${gap > 1 ? `, or ${percent((((last.value / first.value) ** (1 / gap)) - 1) * 100)} a year` : ""}` : `a change of ${money(last.value - first.value, last.currency)}`;
      return out(last, `${lead}${own(last.name)} ${one.label} went from ${say(first.value, first.unit, first.currency)} in fiscal ${first.year} to ${say(last.value, last.unit, last.currency)} in fiscal ${last.year}, ${moved}.${got.length > 2 ? ` In between: ${got.slice(1, -1).map((row) => `${say(row.value, row.unit, row.currency)} in ${row.year}`).join(", ")}.` : ""} From its yearly reports to the SEC.`);
    }
  }

  const rows = await Promise.all(companies.map((company) => Promise.all(wanted.map((one) => figure(company, one, period, given)))));
  const flat = rows.flat();
  const good = flat.filter(({ missing }) => !missing);
  if (!good.length) {
    const [bad] = flat;
    if (companies.length === 1 && !bad.unpriced && named) { const page = await fromPage(named, asked, years).catch(() => null); if (page) return page; }
    if (bad.unpriced && bad.parts?.shares) { const { shares } = bad.parts; return { ...out({ name: bad.name, end: shares.end }, `I have no live share price for ${bad.name}, so I can't give its ${bad.missing} now. It had ${count(shares.val)} shares outstanding on ${longDay(shares.end)}, so multiply the share price by that for the market cap.`) }; }
    throw notFound(`${bad.name} has no ${bad.missing}${period.year ? ` for fiscal ${period.year}` : ""} that I can find in its SEC filings${bad.absent?.length ? ` (no ${bad.absent.map((need) => METRICS[need].label).join(" or ")})` : ""}.`);
  }
  const [main] = good;
  const lacks = flat.filter(({ missing }) => missing).map(({ name, missing, unpriced }) => ` I have no ${unpriced ? "live share price" : missing} for ${name}.`);
  let lead = "";
  if (companies.length > 1) {
    const same = good.filter(({ key }) => key === main.key);
    if (same.length > 1 && /\b(?:grew|grow\w*|growth)\b/i.test(ask) && same.every(({ before }) => before > 0)) {
      const order = same.map((one) => ({ ...one, rise: (one.value / one.before - 1) * 100 })).sort((a, b) => b.rise - a.rise);
      lead = `${order[0].name} grew faster: its ${main.label} rose ${percent(order[0].rise)} against ${order.slice(1).map((one) => `${percent(one.rise)} for ${one.name}`).join(" and ")}. `;
    } else if (same.length > 1) {
      const order = [...same].sort((a, b) => b.value - a.value);
      const asks = ask.match(/^\W*(?:is|does|has|did|was)\b(.*?)\b(?:bigger|larger|higher|more|greater|smaller|lower|less|fewer)\b/i);
      const right = asks ? new RegExp(order[0].name.split(" ")[0].replace(/\W/g, "."), "i").test(asks[1]) !== /\b(?:smaller|lower|less|fewer)\b/i.test(asks[0]) : null;
      lead = `${right === null ? "" : right ? "Yes. " : "No. "}${order[0].name} has the higher ${main.label}, ${say(order[0].value, order[0].unit, order[0].currency)} against ${order.slice(1).map((one) => `${say(one.value, one.unit, one.currency)} for ${one.name}`).join(" and ")}. `;
    }
  } else lead = verdict(ask, main);
  const source = ` From ${companies.length > 1 ? "their" : "its"} reports to the SEC${good.some(({ quote }) => quote?.at) ? `, with ${good.find(({ quote }) => quote?.at).quote.from}` : ""}.`;
  const answer = `${lead}${good.map(sentence).join(" ")}${lacks.join("")}${meaning && companies.length === 1 ? ` ${wanted[0].means}` : ""}${source}`;
  return { ...out(main, answer), asset: companies.map(nameOf).join(", "), metrics: good.map((one) => `${companies.length > 1 ? `${one.name} ` : ""}${one.label}: ${say(one.value, one.unit, one.currency)}`).join("; ") };
}
