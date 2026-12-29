import { badInput, unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";
import COMPANIES from "./companies.js";

const HOSTS = ["data.sec.gov", "efts.sec.gov"];
export const pauses = { sec: [600, 1500] };
const sec = (url, options = {}) => whenFree(() => fetchJson(url, { hosts: HOSTS, name: "SEC EDGAR", timeoutMs: 15_000, maxBytes: 6_000_000, cf: edgeCache(600), ...options }), pauses.sec);
const tidy = (text, max = 160) => {
  const clean = String(text ?? "").replace(/[\u0000-\u001f<>]+/g, " ").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max).replace(/\s+\S*$/, "")}...` : clean;
};
const plain = (text) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const SUFFIX = /\b(?:the|inc|incorporated|corp|corporation|co|company|ltd|limited|plc|llc|lp|holdings?|group|nv|sa|ag|se|com|platforms|class [a-c]|de|new)\b/g;
export const core = (text) => plain(text.replace(/\/.*?\/?$/, "")).replace(SUFFIX, " ").replace(/\s+/g, " ").trim().replace(/ and$/, "") || plain(text);
const ALIAS = { google: "GOOGL", youtube: "GOOGL", facebook: "META", instagram: "META", whatsapp: "META", jpmorgan: "JPM", "jp morgan": "JPM", chase: "JPM", ibm: "IBM", ge: "GE", tsmc: "TSM", microstrategy: "MSTR", strategy: "MSTR", jnj: "JNJ", fedex: "FDX", ups: "UPS", square: "XYZ", "coca cola": "KO", "exxon mobil": "XOM", exxon: "XOM", disney: "DIS", "procter and gamble": "PG", pepsi: "PEP", mcdonalds: "MCD", "bofa": "BAC", citi: "C", amex: "AXP", "warner bros": "WBD", "ge aerospace": "GE" };
// A holding company that took over another's filings, with the number the older ones are under.
const BEFORE = { 2115436: [34088] };
// Words that are a subject before they are part of a company's name.
const SUBJECT = /^(?:(?:stable ?coins?|bitcoins?|crypto(?:currency|currencies)?|ethereum|lithium|gold|silver|copper|oil|gas|natural gas|uranium|cannabis|energy|water|solar|nuclear|data(?: centers?)?|ai|artificial intelligence|climate|cyber ?security|health|healthcare|food|drugs?|banks?|insurance|tobacco|medical devices?|vaccines?|real estate|digital assets?|privacy|semiconductors?|chips?|electric vehicles?|steel|aluminum|wind)\s?)+$/i;

let table;
const companies = () => (table ??= COMPANIES.split("\n").map((row) => {
  const [cik, ticker, entity, short] = row.split("|");
  return { cik: Number(cik), ticker, entity, core: short || entity.toLowerCase() };
}));

// The SEC registrant that a name or ticker means, or null when it isn't one.
export async function findCompany(name) {
  const typed = name.replace(/\((?:NYSE|NASDAQ|AMEX|OTC\w*)\s*:?\s*([A-Z.-]+)\)/i, " $1 ").trim();
  const inside = typed.match(/\(([A-Z][A-Z.-]{0,5})\)/)?.[1] ?? (typed === name.trim() ? null : typed.split(/\s+/).at(-1));
  const goal = core(typed.replace(/\([^)]*\)/g, " "));
  const alias = ALIAS[goal] ?? ALIAS[plain(typed)];
  const ticker = (alias ?? inside ?? (/^\$?[A-Z][A-Z.-]{0,5}$/.test(typed) ? typed.replace("$", "") : null))?.replace(".", "-");
  const byTicker = ticker && !(SUBJECT.test(ticker) && ticker === typed) && companies().find((one) => one.ticker === ticker);
  if (byTicker) return byTicker;
  if (!alias && (!goal || goal.split(" ").length > 6 || SUBJECT.test(goal))) return null;
  const known = companies().find((one) => one.core === goal) ?? companies().find((one) => `${one.core} `.startsWith(`${goal} `)) ?? (goal.length > 5 ? companies().find((one) => one.core.replaceAll(" ", "") === goal.replaceAll(" ", "")) : null);
  if (known) return known;
  const { data } = await sec(`https://efts.sec.gov/LATEST/search-index?keysTyped=${encodeURIComponent(tidy(ticker || goal, 60))}`);
  const hits = (data?.hits?.hits ?? []).map(({ _id, _source }) => ({ cik: Number(_id), entity: tidy(_source?.entity).replace(/\s*\([^)]*\)\s*$/, ""), tickers: String(_source?.tickers ?? "").split(/[\s,]+/), rank: (_source?.rank ?? 0) + (_source?.tickers ? 1e12 : 0) })).filter(({ cik }) => cik > 0);
  return hits.find(({ tickers }) => ticker && tickers.includes(ticker)) ?? hits.filter(({ entity }) => core(entity) === goal).sort((a, b) => b.rank - a.rank)[0] ?? null;
}

const KINDS = {
  "10-K": "annual report", "10-Q": "quarterly report", "8-K": "current report", "20-F": "annual report", "40-F": "annual report", "6-K": "foreign issuer report", "DEF 14A": "proxy statement", "DEFA14A": "extra proxy material", "S-1": "registration of new shares", "S-3": "shelf registration", "S-3ASR": "shelf registration", "S-4": "merger registration", "S-8": "employee share plan registration",
  "424B2": "prospectus supplement", "424B5": "prospectus supplement", "424B3": "prospectus", "FWP": "offering terms", "11-K": "employee plan report", "SD": "conflict minerals report", "ARS": "annual report to shareholders", "SC 13G": "large holder report", "SC 13G/A": "large holder report", "SCHEDULE 13G": "large holder report", "SCHEDULE 13G/A": "large holder report", "SC 13D": "activist holder report", "SCHEDULE 13D": "activist holder report", "13F-HR": "fund holdings report", 3: "insider's first ownership report", 4: "insider trade report", 5: "insider yearly report", 144: "planned insider sale", "NT 10-K": "late annual report notice", "NT 10-Q": "late quarterly report notice", "NPORT-P": "monthly fund holdings", 425: "merger communication", "10-D": "asset-backed securities report", DRS: "draft share registration", "25-NSE": "removal of a security from listing", CERT: "exchange listing approval", "8-A12B": "listing registration", EFFECT: "registration took effect", "PRE 14C": "preliminary information statement", "DEF 14C": "information statement", "PRE 14A": "preliminary proxy statement", "N-PX": "proxy voting record", "497K": "fund summary prospectus", D: "private share offering", "S-3/A": "shelf registration", CORRESP: "letter to the SEC", UPLOAD: "SEC staff letter",
};
const ITEMS = { 1.01: "material agreement", 1.02: "agreement ended", 1.03: "bankruptcy", 1.05: "cybersecurity incident", 2.01: "acquisition or disposal completed", 2.02: "financial results", 2.03: "new debt", 2.05: "restructuring costs", 2.06: "impairment", 3.01: "delisting notice", 3.02: "unregistered share sale", 4.01: "auditor change", 4.02: "past accounts can't be relied on", 5.01: "change of control", 5.02: "director or officer change", 5.03: "bylaw change", 5.07: "shareholder vote", 7.01: "Regulation FD disclosure", 8.01: "other events" };

const titleOf = (form, items) => {
  const kind = KINDS[form] ?? KINDS[form.replace(/\/A$/, "")];
  const about = String(items ?? "").split(",").map((item) => ITEMS[Number(item)]).filter(Boolean);
  return `${/^\d+$/.test(form) ? "Form " : ""}${form}${kind ? ` (${kind}${/\/A$/.test(form) && !KINDS[form] ? ", amended" : ""}${about.length ? `: ${about.slice(0, 3).join(", ")}` : ""})` : ""}`;
};

// Everything one company filed in a period, newest first.
async function filedBy(cik, [first, last]) {
  const { data } = await sec(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`);
  if (!data?.filings?.recent) throw unavailable("SEC EDGAR sent an unreadable answer. Try again shortly.");
  const pages = [data.filings.recent];
  const oldest = data.filings.recent.filingDate.at(-1) ?? "";
  for (const { name, filingFrom, filingTo } of data.filings.files ?? []) {
    if (first <= oldest && filingTo >= first && filingFrom <= last && /^CIK\d{10}-submissions-\d{3}\.json$/.test(name) && pages.length < 4) pages.push((await sec(`https://data.sec.gov/submissions/${name}`)).data ?? { form: [] });
  }
  const all = pages.flatMap((page) => page.form.map((form, i) => ({ form, date: page.filingDate[i], items: page.items?.[i], number: page.accessionNumber[i], file: page.primaryDocument?.[i], covers: page.reportDate?.[i] })));
  return {
    name: tidy(data.name).replace(/\s*\/.*$/, ""), tickers: (data.tickers ?? []).slice(0, 3),
    filings: all.filter(({ date }) => date >= first && date <= last).map(({ form, date, items, number, file, covers }) => ({
      form, date, number, covers, title: titleOf(form, items), url: `https://www.sec.gov/Archives/edgar/data/${cik}/${number.replaceAll("-", "")}/${/^[\w./-]+$/.test(file ?? "") ? file : ""}`,
    })),
  };
}

export async function companyFilings({ cik }, period) {
  const [now, ...before] = await Promise.all([cik, ...(BEFORE[cik] ?? [])].map((one) => filedBy(one, period)));
  const seen = new Set();
  const filings = [now, ...before].flatMap((one) => one.filings).filter(({ number }) => !seen.has(number) && seen.add(number));
  return { ...now, filings: before.length ? filings.sort((a, b) => b.date.localeCompare(a.date)) : filings };
}

const quoted = (topic) => `"${topic.replace(/["\\]/g, " ").trim()}"`;

// Rules and notices in the US Federal Register that mention a topic.
export async function registerDocuments(topic, [first, last]) {
  const query = new URLSearchParams([["per_page", "20"], ["order", "newest"], ["conditions[term]", topic.includes(" ") ? quoted(topic) : topic], ["conditions[publication_date][gte]", first], ["conditions[publication_date][lte]", last], ...["title", "html_url", "publication_date", "type", "agency_names"].map((field) => ["fields[]", field])]);
  const { data } = await fetchJson(`https://www.federalregister.gov/api/v1/documents.json?${query}`, { hosts: ["www.federalregister.gov"], name: "The Federal Register", timeoutMs: 12_000, cf: edgeCache(600) });
  return { count: data?.count ?? 0, filings: (data?.results ?? []).map((one) => ({ form: tidy(one.type, 30), date: tidy(one.publication_date, 10), title: `${tidy(one.type, 30)} from ${tidy(one.agency_names?.at(-1) ?? "a US agency", 80)}: ${tidy(one.title)}`, url: String(one.html_url).startsWith("https://www.federalregister.gov/") ? one.html_url : null })) };
}

// Company filings anywhere in EDGAR whose text mentions a topic.
export async function mentions(topic, [first, last], form) {
  const query = new URLSearchParams({ q: quoted(topic), dateRange: "custom", startdt: first, enddt: last, ...(form ? { forms: form } : {}) });
  const { data } = await sec(`https://efts.sec.gov/LATEST/search-index?${query}`);
  const seen = new Set();
  const filings = (data?.hits?.hits ?? []).flatMap(({ _id, _source: one }) => {
    if (!one?.adsh || seen.has(one.adsh)) return [];
    seen.add(one.adsh);
    const who = tidy(one.display_names?.[0]).replace(/\s*\(CIK \d+\)/, "");
    return [{ form: tidy(one.form, 20), date: tidy(one.file_date, 10), title: `${who}: ${titleOf(tidy(one.form, 20), one.items?.join(","))}`, url: `https://www.sec.gov/Archives/edgar/data/${Number(one.ciks?.[0])}/${one.adsh.replaceAll("-", "")}/${encodeURIComponent(String(_id).split(":")[1] ?? "")}` }];
  });
  const total = data?.hits?.total;
  const useful = filings.filter(({ form }) => !/^(?:NPORT|N-|497|485)/.test(form));
  return { count: total?.value ?? 0, more: total?.relation === "gte", filings: (useful.length ? useful : filings).sort((a, b) => b.date.localeCompare(a.date)) };
}

const FDA = { drug: "drug", food: "food", device: "device" };
export async function recalls(topic, [first, last]) {
  const flat = (day) => day.replaceAll("-", "");
  const words = topic.replace(/[^\p{L}\p{N} -]/gu, " ").replace(/\b(?:recalls?|recalled|fda)\b/gi, " ").trim();
  if (!words) throw badInput("Name the product to look for.");
  const found = await Promise.all(Object.keys(FDA).map(async (kind) => {
    const phrase = encodeURIComponent(`"${words}"`);
    const { data } = await fetchJson(`https://api.fda.gov/${kind}/enforcement.json?search=(reason_for_recall:${phrase}+OR+product_description:${phrase}+OR+recalling_firm:${phrase})+AND+report_date:[${flat(first)}+TO+${flat(last)}]&limit=10&sort=report_date:desc`, { hosts: ["api.fda.gov"], name: "openFDA", timeoutMs: 10_000, cf: edgeCache(600) });
    return { count: data?.meta?.results?.total ?? 0, filings: (data?.results ?? []).map((one) => ({ form: "Recall", date: tidy(one.report_date, 8).replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3"), title: `FDA ${kind} recall, ${tidy(one.classification, 12)}, by ${tidy(one.recalling_firm, 60)}: ${tidy(one.product_description, 90)}`, url: "https://www.accessdata.fda.gov/scripts/ires/index.cfm" })) };
  }).map((step) => step.catch(() => ({ count: 0, filings: [] }))));
  return { count: found.reduce((sum, { count }) => sum + count, 0), filings: found.flatMap(({ filings }) => filings).sort((a, b) => b.date.localeCompare(a.date)) };
}
