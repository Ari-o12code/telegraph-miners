import { clean } from "../../lib/model.js";
import { edgeCache, fetchJson } from "../../lib/upstream.js";
import { mentions } from "../convert/money.js";
import { terms } from "./pages.js";

// Live figures from the other services here, for questions a web page would answer late.
const HOSTS = { PROFILE: "profile", NEWS: "news", PRICES: "prices", STOCKS: "stocks", CONVERT: "convert", RATES: "rates", WEATHER: "weather", ECONOMY: "economy", CVE: "cve", STORMS: "storms" };

async function own(env, name, path, params) {
  const address = `https://miner-${HOSTS[name]}.plain-checks.workers.dev${path}?${new URLSearchParams(params)}`;
  const options = { signal: AbortSignal.timeout(12_000) };
  const response = await (env?.[name] ? env[name].fetch(address, options) : fetch(address, options));
  const body = await response.json();
  return response.ok && !body.code && typeof body.answer === "string" ? body : null;
}

const currencies = (text) => [...new Set(mentions(text).map(({ code }) => code))];

const COINS = "bitcoin|btc|ethereum|ether|eth|solana|sol|xrp|ripple|dogecoin|doge|cardano|ada|bnb|litecoin|ltc|tron|trx|chainlink|avalanche|avax|polkadot|toncoin|sui|stellar|xlm|monero";
const PLACE = /\b(?:in|at|for|near|around)\s+(?:the\s+)?(\p{Lu}[\p{L}'.-]*(?:[ ,]+(?:de|la|of|the|and|\p{Lu}[\p{L}'.-]*))*)/u;
const place = (text) => text.match(PLACE)?.[1]?.replace(/[,. ]+$/, "").replace(/\s+(?:of|the|and|de|la)$/, "");

// "the CEO of Nvidia", "Airbus's chief executive", "does Toyota employ".
const COMPANY = String.raw`(\p{Lu}[\p{L}\d&.-]*(?:\s+(?:(?:of|and|&)\s+)?\p{Lu}[\p{L}\d&.-]*)*)`;
const companyIn = (text) => (text.match(new RegExp(`\\b(?:of|at|does|for)\\s+(?:the\\s+)?${COMPANY}`, "u")) ?? text.match(new RegExp(`${COMPANY}['’]s?\\s`, "u")))?.[1]?.replace(/[.\s]+$/, "") ?? null;

const ROUTES = [
  { name: "PRICES", path: "/v1/price", when: new RegExp(`\\b(${COINS})\\b[^?]*\\b(?:price|worth|cost|trading|value|usd|dollars?)\\b|\\b(?:price|value|worth|cost)\\b[^?]*\\b(${COINS})\\b`, "i"), take: (text, hit) => ({ symbol: hit[1] ?? hit[2] }) },
  // One PAXG token stands for one troy ounce of gold.
  { name: "PRICES", path: "/v1/price", when: /\bgold\b[^?]*\b(?:price|worth|cost|trading)\b|\b(?:price|worth|cost)\b[^?]*\bgold\b/i, take: () => ({ symbol: "PAXG" }) },
  { name: "STOCKS", path: "/v1/share", when: /\b(?:share|stock)s?\b[^?]*\b(?:price|trading|worth|cost)\b|\b(?:price|cost|worth)\b[^?]*\b(?:share|stock)s?\b/i, take: (text) => ({ ticker: text.slice(0, 200) }) },
  { name: "CONVERT", path: "/v1/convert", when: /\b([A-Z]{3})\s*(?:to|\/|in|into|vs|against)\s*([A-Z]{3})\b/, take: (text, hit) => ({ from_currency: hit[1], to_currency: hit[2] }) },
  // "the euro to the naira", by name.
  { name: "CONVERT", path: "/v1/convert", when: /\b(?:exchange rate|convert|worth|how (?:much|many)|rate|value)\b/i, take: (text) => { const named = currencies(text); return named.length === 2 && !/\b[A-Z]{3}\s*(?:to|\/|in|into|vs|against)\s*[A-Z]{3}\b/.test(text) ? { from_currency: named[0], to_currency: named[1], question: text.slice(0, 300) } : null; } },
  { name: "RATES", path: "/v1/rate", when: /\b(?:mortgage|treasury|fed(?:eral)? funds?|federal reserve|the fed|fomc|prime|sofr)\b[^?]*\b(?:rates?|yields?)\b|\b(?:rates?|yields?)\b[^?]*\b(?:mortgage|treasury|fed|federal reserve|fomc|prime|sofr)\b/i, take: (text) => ({ rate: /\bmortgage/i.test(text) ? "30-year mortgage rate" : /\btreasury/i.test(text) ? text.slice(0, 200) : /\bprime\b/i.test(text) ? "prime rate" : /\bsofr\b/i.test(text) ? "SOFR" : "federal funds rate" }) },
  { name: "WEATHER", path: "/v1/temperature", when: /\b(?:temperature|how (?:hot|cold|warm)|weather)\b/i, take: (text) => (place(text) ? { location: place(text) } : null) },
  { name: "STORMS", path: "/v1/storm", when: /\b(?:storm|hurricane|typhoon|cyclone|gale)s?\b[^?]*\b(?:warning|alert|risk|now|today|tonight|coming)\b/i, take: (text) => (place(text) ? { location: place(text) } : null) },
  { name: "ECONOMY", path: "/v1/indicator", when: /\b(how many people|inflation|unemployment(?: rate)?|gdp growth|gdp per capita|gdp|population|public debt)\b/i, take: (text, hit) => { const where = place(text) ?? text.match(/\b(\p{Lu}[\p{L}]+(?: \p{Lu}[\p{L}]+)*)'s\b/u)?.[1]; return where ? { indicator: /people/i.test(hit[1]) ? "population" : hit[1], country: where } : null; } },
  // Who runs a company, where it sits and how many work there.
  { name: "PROFILE", path: "/v1/profile", when: /\b(?:ceo|chief executive|headquarter\w*|employees|employs?|work(?:s|ers)? (?:at|for)|staff)\b/i, take: (text) => (companyIn(text) ? { company: companyIn(text) } : null) },
  { name: "CVE", path: "/v1/cvss", when: /\b(CVE-\d{4}-\d{4,7})\b/i, take: (text, hit) => ({ cve_id: hit[1] }) },
];

export function plan(text) {
  return ROUTES.map(({ name, path, when, take }) => { const hit = text.match(when); const params = hit && take(text, hit); return params ? { name, path, params } : null; }).filter(Boolean).slice(0, 3);
}

const VERSION = /\b(?:version|release|lts|end of life|eol|supported)\b/i;
const NOT_NAME = /\b(?:versions?|releases?|released|stable|lts|end|life|eol|supported|until|support|number|programming|language|framework|database|operating system|software|date|out|runtime|major|new|reach|reaches|still|get|security|updates?|lifecycle)\b/gi;

// The newest release of a software product, from endoflife.date.
export async function release(text) {
  if (!VERSION.test(text)) return null;
  const cycle = text.match(/(?<![\w.])v?(\d{1,4}(?:\.\d{1,2})?)(?:\.x)?(?![\w.]*\d)/)?.[1];
  const product = terms(text).replace(NOT_NAME, " ").replace(/(?<=\s)v?\d[\d .x]*(?=\s|$)/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  const names = [...new Set([product.replace(/[ .]+/g, "-"), product.replace(/[ .-]+/g, ""), product.split(" ")[0], product.split(" ").at(-1)])].filter((name) => /^[a-z0-9+-]{2,40}$/.test(name));
  for (const name of names) {
    const { data } = await fetchJson(`https://endoflife.date/api/v1/products/${encodeURIComponent(name)}`, { hosts: ["endoflife.date"], name: "endoflife.date", timeoutMs: 5000, cf: edgeCache(21_600) }).catch(() => ({}));
    const rows = data?.result?.releases;
    if (!Array.isArray(rows) || !rows.length) continue;
    const asked = cycle && rows.find(({ name: line }) => line === cycle);
    const [top] = rows;
    const lts = rows.find(({ isLts, isEol }) => isLts && !isEol);
    const say = ({ label, name: line, latest, releaseDate, eolFrom }) => `${latest?.name ?? label ?? line}${latest?.date ? `, released ${latest.date}` : ""} (the ${label ?? line} line${latest?.date && releaseDate < latest.date ? `, first released ${releaseDate}` : ""}${eolFrom ? `, supported until ${eolFrom}` : ""})`;
    if (asked) return clean(`${data.result.label ?? name} ${cycle}: the newest release is ${say(asked)}. It ${asked.isEol ? "is no longer supported" : "is still supported"}, from endoflife.date. The latest line is ${top.label ?? top.name}.`, 600);
    return clean(`The latest release of ${data.result.label ?? name} is ${say(top)}, from endoflife.date.${lts && lts !== top ? ` The latest long-term support release is ${say(lts)}.` : ""}`, 600);
  }
  return null;
}

export async function liveFigures(text, env) {
  const [version, ...found] = await Promise.all([release(text).catch(() => null), ...plan(text).map(({ name, path, params }) => own(env, name, path, params).catch(() => null))]);
  return [version, ...found.filter(Boolean).map(({ answer }) => answer.slice(0, 700))].filter(Boolean);
}

export async function headlines(query, question, env) {
  const body = await own(env, "NEWS", "/v1/headlines", { topic: query.slice(0, 300) }).catch(() => null);
  if (!body?.headlines?.length) return [];
  return body.headlines.slice(0, 6).map((title, i) => ({ title, url: body.urls?.[i] ?? null, date: body.published?.[i]?.slice(0, 10) ?? null, close: !/^No headline/.test(body.answer) }));
}
