import { badInput, notFound, unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";

const ASX = "asx.api.markitdigital.com";
const YAHOO = "query1.finance.yahoo.com";
const KNOWN = {
  bhp: "BHP", "bhp billiton": "BHP", commbank: "CBA", "commonwealth bank": "CBA", csl: "CSL", nab: "NAB", "national australia bank": "NAB", westpac: "WBC", anz: "ANZ", macquarie: "MQG", "macquarie group": "MQG", wesfarmers: "WES", woolworths: "WOW", "woolworths group": "WOW",
  telstra: "TLS", "rio tinto": "RIO", rio: "RIO", fortescue: "FMG", "fortescue metals": "FMG", woodside: "WDS", "woodside energy": "WDS", santos: "STO", goodman: "GMG", "goodman group": "GMG", transurban: "TCL", coles: "COL", "coles group": "COL", qantas: "QAN", xero: "XRO", wisetech: "WTC",
  "wisetech global": "WTC", rea: "REA", "rea group": "REA", aristocrat: "ALL", "aristocrat leisure": "ALL", brambles: "BXB", qbe: "QBE", "qbe insurance": "QBE", suncorp: "SUN", "insurance australia group": "IAG", iag: "IAG", cochlear: "COH", resmed: "RMD", "james hardie": "JHX", origin: "ORG", "origin energy": "ORG",
  agl: "AGL", "agl energy": "AGL", scentre: "SCG", "scentre group": "SCG", "pro medicus": "PME", "northern star": "NST", evolution: "EVN", "evolution mining": "EVN", pilbara: "PLS", "pilbara minerals": "PLS", "south32": "S32", "mineral resources": "MIN", "jb hi-fi": "JBH", "jb hi fi": "JBH", "carsales": "CAR", "car group": "CAR",
  computershare: "CPU", sonic: "SHL", "sonic healthcare": "SHL", "ramsay health care": "RHC", "ramsay": "RHC", bluescope: "BSL", "bluescope steel": "BSL", stockland: "SGP", mirvac: "MGR", dexus: "DXS", "treasury wine": "TWE", "treasury wine estates": "TWE", medibank: "MPL", "medibank private": "MPL", "flight centre": "FLT", zip: "ZIP", "zip co": "ZIP", "domino's": "DMP", "dominos": "DMP", "domino's pizza": "DMP", "harvey norman": "HVN", "bank of queensland": "BOQ", "bendigo": "BEN", "bendigo bank": "BEN", "bendigo and adelaide bank": "BEN", "asx limited": "ASX", "life360": "360", nextdc: "NXT", "technology one": "TNE", technologyone: "TNE", lynas: "LYC", "lynas rare earths": "LYC", whitehaven: "WHC", "whitehaven coal": "WHC", ampol: "ALD", "a2 milk": "A2M", "star entertainment": "SGR", "virgin australia": "VGN",
};
const FILLER = /\b(?:what(?:'s|’s| is| are| was| does)?|how much|is|are|the|a|an|one|of|in|on|for|at|to|and|current(?:ly)?|latest|live|last|right now|now|today|please|tell me|give me|get|fetch|find|check|look up|quote|share|shares|stock|stocks|equity|security|price|prices|priced|trading|trade[sd]?|worth|cost|value|asx|australian?|australia|securities exchange|stock exchange|exchange|listed|ordinary|aud|a\$|dollars?|per|ticker|symbol|code|company|report|return|me|i|need|want|do|does|its|it|as|with)\b/gi;

const loose = (text) => text.toLowerCase().replace(/[’]/g, "'").replace(/'s\b(?! (?:pizza|leisure))/g, "").replace(/[^a-z0-9&' -]+/g, " ").replace(/\s+/g, " ").trim();

// A code that is marked as one, or a name to search for.
export function readAsk(given) {
  const text = given.trim();
  if (!text) throw badInput("ticker must be an ASX code, for example BHP.");
  const alone = text.toUpperCase().replace(/^(?:\$|ASX:\s*|XASX:\s*)/, "").replace(/(?:\.AX|\.ASX|:ASX|:AU| AU|\.AU| ASX)$/, "");
  if (/^[A-Z0-9]{3,5}$/.test(alone) && (text === text.toUpperCase() || !KNOWN[text.toLowerCase()])) return { code: alone, name: text };
  const marked = text.match(/\b(?:ASX|XASX)\s*:\s*([A-Za-z0-9]{3,5})\b/i)?.[1] ?? text.match(/\b([A-Za-z0-9]{3,5})(?:\.AX|\.ASX|:AU|\.AU|:ASX)\b/i)?.[1] ?? text.match(/\(\s*\$?([A-Z0-9]{3,5})\s*\)/)?.[1] ?? text.match(/\$([A-Za-z][A-Za-z0-9]{2,4})\b/)?.[1] ?? text.match(/\b(?:ticker|code|symbol)\s*(?:is|=|:)?\s*["']?([A-Z0-9]{3,5})\b/)?.[1];
  if (marked && !/^(?:asx|aud)$/i.test(marked)) return { code: marked.toUpperCase(), name: null };
  const said = ` ${loose(text)} `;
  const named = Object.keys(KNOWN).filter((key) => said.includes(` ${key} `)).sort((a, b) => b.length - a.length)[0];
  if (named) return { code: KNOWN[named], name: named };
  const shouted = (text.match(/\b[A-Z0-9]{3,5}\b/g) ?? []).find((word) => /[A-Z]/.test(word) && !/^(?:ASX|AUD|USD|ETF|THE|WHAT|AEDT|AEST|NOW|GET|LTD|ASX200|INC|PLC|AND|FOR)$/.test(word));
  if (shouted) return { code: shouted, name: null };
  const name = loose(text).replace(FILLER, " ").replace(/\b(?:limited|ltd|inc|corp(?:oration)?|plc|holdings?|group)\b/g, " ").replace(/\s+/g, " ").trim();
  if (name.length < 2) throw badInput("Name the ASX share, for example BHP or Woolworths.");
  return { code: null, name: name.slice(0, 60) };
}

const get = (path) => whenFree(() => fetchJson(`https://${ASX}/asx-research/1.0/${path}`, { hosts: [ASX], name: "ASX", missing: [400, 404], timeoutMs: 8000, cf: edgeCache(20) }), [700, 2000]);

async function fromAsx(code) {
  const { data } = await get(`companies/${code}/header`);
  const one = data?.data;
  if (!one || one.symbol !== code) return null;
  if (!(one.priceLast > 0)) throw unavailable(`ASX shows no price for ${code} right now.`);
  return { code, company: tidyName(one.displayName), price: one.priceLast, change: one.priceChangePercent, volume: one.volume, at: null, source: "ASX" };
}

async function fromYahoo(code) {
  const { data } = await fetchJson(`https://${YAHOO}/v8/finance/chart/${code}.AX?interval=1d&range=1d`, { hosts: [YAHOO], name: "Yahoo Finance", timeoutMs: 6000, cf: edgeCache(20) });
  const meta = data?.chart?.result?.[0]?.meta;
  if (!meta || meta.currency !== "AUD" || !(meta.regularMarketPrice > 0)) return null;
  return { code, company: tidyName(meta.longName ?? meta.shortName), price: meta.regularMarketPrice, change: meta.regularMarketChangePercent ?? null, volume: meta.regularMarketVolume ?? null, at: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null, source: "Yahoo Finance" };
}

export const tidyName = (name) => String(name ?? "").replace(/[^\p{L}\p{N} &.,'()/-]/gu, "").replace(/\.$/, "").slice(0, 80).split(" ").map((word) => (/^[A-Z]{4,}$/.test(word) || /^(?:AND|OF|THE|NEW|OIL|GAS|FOR)$/.test(word) ? word[0] + word.slice(1).toLowerCase() : word)).join(" ").replace(/ (?:Of|And|For) /g, (word) => word.toLowerCase());

async function search(name) {
  const { data } = await get(`search/predictive?searchText=${encodeURIComponent(name)}`);
  const items = (data?.data?.items ?? []).filter(({ symbol }) => /^[A-Z0-9]{3,5}$/.test(symbol ?? ""));
  const words = name.toLowerCase().split(" ");
  const fit = ({ displayName = "" }) => words.filter((word) => displayName.toLowerCase().includes(word)).length;
  return items.map((item) => ({ item, fits: fit(item) })).filter(({ fits }) => fits >= Math.ceil(words.length / 2)).sort((a, b) => b.fits - a.fits || (b.item.marketCap ?? 0) - (a.item.marketCap ?? 0))[0]?.item.symbol ?? null;
}

// The exchange trades from 10:00 to 16:00 in Sydney, Monday to Friday.
export function session(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Sydney", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).map(({ type, value }) => [type, value]));
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  return !/Sat|Sun/.test(parts.weekday) && minutes >= 600 && minutes < 972;
}

export async function asxShare({ ticker, question = "" }, now = Date.now()) {
  let ask = readAsk(ticker);
  let code = ask.code ?? (await search(ask.name));
  if (!code && question) { ask = readAsk(question); code = ask.code ?? (await search(ask.name)); }
  if (!code) throw notFound(`I found no ASX share called ${ask.name}.`);
  const [asx, yahoo] = await Promise.allSettled([fromAsx(code), fromYahoo(code)]);
  let found = asx.value ?? yahoo.value;
  if (!found && ask.name && ask.name !== code) {
    const other = await search(loose(ask.name));
    if (other && other !== code) found = (await fromAsx(other)) ?? (await fromYahoo(other));
  }
  if (!found) {
    if (asx.status === "rejected") throw asx.reason;
    throw notFound(`${code} is not a code on the ASX.`);
  }
  const at = found.at ?? yahoo.value?.at ?? null;
  const price = found.price < 1 ? found.price : Math.round(found.price * 1000) / 1000;
  const said = `A$${price.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
  const open = session(now);
  const move = Number.isFinite(found.change) ? `, ${found.change >= 0 ? "up" : "down"} ${Math.abs(found.change).toFixed(2)}% on the day` : "";
  const when = at ? `, traded ${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC` : "";
  return {
    ticker: found.code, company: found.company, price_aud: price, currency: "AUD", change_pct: Number.isFinite(found.change) ? Math.round(found.change * 100) / 100 : null, market_open: open, updated_at: at, source: found.source,
    answer: `${said}. That is the ${open ? "latest" : "last"} price of one ${found.company} share (ASX: ${found.code})${move}${when}, from ${found.source}. ${open ? "The exchange is open and prices can run 20 minutes behind." : "The exchange is closed right now."}`,
  };
}
