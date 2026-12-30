import { plain as lower } from "./countries.js";
import { clean } from "./model.js";
import { edgeCache, fetchJson, whenFree } from "./upstream.js";

const MARKETS = "gamma-api.polymarket.com";
const WIKI = "en.wikipedia.org";
const wiki = (url, options) => whenFree(() => fetchJson(url, { hosts: [WIKI], name: "Wikipedia", timeoutMs: 8000, ...options }), [700, 1500, 3000]);
const list = (value) => { if (Array.isArray(value)) return value; try { return JSON.parse(value ?? "[]"); } catch { return []; } };

// Settled and open events from the public Polymarket records, nearest in wording first.
export async function searchEvents(words, limit = 12) {
  const query = new URLSearchParams({ q: words.slice(0, 120), limit_per_type: String(limit), optimized: "true", keep_closed_markets: "1", search_tags: "false", search_profiles: "false" });
  const { data } = await fetchJson(`https://${MARKETS}/public-search?${query}`, { hosts: [MARKETS], name: "Polymarket", timeoutMs: 9000, maxBytes: 3_000_000, cf: edgeCache(300) });
  return (data?.events ?? []).map((event) => ({
    title: clean(event.title, 160), slug: event.slug, closed: event.closed === true, ends: (event.endDate ?? "").slice(0, 10),
    markets: (event.markets ?? []).map((market) => ({ name: clean(market.groupItemTitle, 100), question: clean(market.question, 200), slug: market.slug, closed: market.closed === true, outcomes: list(market.outcomes).map((one) => clean(one, 60)), prices: list(market.outcomePrices).map(Number) })),
  }));
}

const oneMarket = (data) => {
  const [market] = Array.isArray(data) ? data : [];
  const [event] = market?.events ?? [];
  if (!event) return null;
  return { settled: (market.closedTime ?? event.closedTime ?? "").slice(0, 10) || null, title: clean(event.title, 160), slug: event.slug, score: event.score || null, closed: market.closed === true, date: event.eventDate ?? (event.startTime ?? event.endDate ?? "").slice(0, 10), start: event.startTime ?? market.gameStartTime ?? null, period: event.period ?? null, elapsed: event.elapsed || null, live: event.live === true, ended: event.ended === true, league: event.slug?.split("-")[0] ?? null, outcomes: list(market.outcomes).map((one) => clean(one, 60)), prices: list(market.outcomePrices).map(Number), question: clean(market.question, 200), name: clean(market.groupItemTitle, 100) };
};
export async function readMarket(slug) {
  for (const closed of ["true", "false"]) {
    const { data } = await fetchJson(`https://${MARKETS}/markets?${new URLSearchParams({ slug, closed })}`, { hosts: [MARKETS], name: "Polymarket", timeoutMs: 9000, cf: edgeCache(300) });
    const found = oneMarket(data);
    if (found) return found;
  }
  return null;
}
// The main market of every game that ended in a span of days.
export async function gamesBetween(from, to, tag, closed = "true") {
  const pages = await Promise.all(["0", "100"].map((offset) => fetchJson(`https://${MARKETS}/markets?${new URLSearchParams({ closed, sports_market_types: "moneyline", end_date_min: `${from}T00:00:00Z`, end_date_max: `${to}T23:59:59Z`, limit: "100", offset, ...(tag ? { tag_id: tag } : {}), order: "volumeNum", ascending: "false" })}`, { hosts: [MARKETS], name: "Polymarket", timeoutMs: 12_000, maxBytes: 3_000_000, cf: edgeCache(300) }).catch(() => ({ data: [] }))));
  return pages.flatMap(({ data }) => (Array.isArray(data) ? data : [])).map((market) => oneMarket([market])).filter(Boolean);
}

// Encyclopedia pages nearest to some words, with the opening text and the data item behind each.
export async function pagesOn(words, count = 3) {
  const query = new URLSearchParams({ action: "query", format: "json", generator: "search", gsrsearch: words.slice(0, 200), gsrlimit: String(count), prop: "extracts|pageprops", ppprop: "wikibase_item", explaintext: "1", exintro: "1", exlimit: String(count), redirects: "1" });
  const { data } = await wiki(`https://${WIKI}/w/api.php?${query}`, { cf: edgeCache(3600) });
  return Object.values(data?.query?.pages ?? {}).sort((a, b) => a.index - b.index).map(({ title, extract, pageprops }) => ({ title: clean(title, 120), text: clean(extract, 2400), item: pageprops?.wikibase_item ?? null }));
}
// The box of facts at the top of a page, as name and value pairs.
export async function factsBox(title, { money = false } = {}) {
  const { data } = await wiki(`https://${WIKI}/w/api.php?${new URLSearchParams({ action: "query", format: "json", prop: "revisions", rvprop: "content", rvslots: "main", rvsection: "0", titles: title, redirects: "1" })}`, { cf: edgeCache(3600) });
  const text = Object.values(data?.query?.pages ?? {})[0]?.revisions?.[0]?.slots?.main?.["*"] ?? "";
  const facts = {};
  // Amounts can stand inside a currency template.
  const plainer = money ? text.replace(/\{\{\s*(US\$|[A-Z]{2,3}\$?|[€£¥₩₹$])\s*\|\s*([^}|]+)[^}]*\}\}/g, "$1 $2").replace(/\{\{\s*([A-Z]{3})Convert\s*\|\s*([^}|]+)\|?\s*([a-z]?)[^}]*\}\}/g, (_, unit, size, scale) => `${unit} ${size} ${{ b: "billion", t: "trillion", m: "million", c: "crore", lc: "lakh crore" }[scale] ?? ""}`) : text;
  for (const [, name, value] of plainer.matchAll(/^[ \t]*\|[ \t]*([\w ]+?)[ \t]*=[ \t]*(.+)$/gm)) {
    const said = value.replace(/<ref[^>]*\/>|<ref.*?<\/ref>|<!--.*?-->/gs, "").replace(/\{\{(?:start date|date)\|(\d{4})\|(\d{1,2})\|(\d{1,2})[^}]*\}\}/gi, (_, y, m, d) => `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`).replace(/\{\{(?:fb|fbw|flagicon|nft|cr|cr-rt|fb-rt|fbw-rt|crw|ru|ru-rt)\|([^}|]+)[^}]*\}\}/gi, "$1").replace(/\{\{nowrap\|([^}]*)\}\}/gi, "$1").replace(/\{\{[^}]*\}\}/g, "").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/'{2,}|<[^>]+>/g, " ");
    facts[name.trim().toLowerCase()] ??= clean(said, 160);
  }
  return facts;
}

const DATA = "www.wikidata.org";
const claimIds = (claims, name) => (claims?.[name] ?? []).filter(({ rank }) => rank !== "deprecated").map(({ mainsnak }) => mainsnak?.datavalue?.value?.id).filter(Boolean);
// Who won, by the structured record: winner, successful candidate or gold.
export async function winnerOf(item) {
  const { data } = await fetchJson(`https://${DATA}/wiki/Special:EntityData/${item}.json`, { hosts: [DATA], name: "Wikidata", timeoutMs: 8000, maxBytes: 6_000_000, cf: edgeCache(3600) });
  const claims = Object.values(data?.entities ?? {})[0]?.claims;
  const ids = [...claimIds(claims, "P1346"), ...claimIds(claims, "P991")].slice(0, 3);
  if (!ids.length) return [];
  const { data: named } = await fetchJson(`https://${DATA}/w/api.php?${new URLSearchParams({ action: "wbgetentities", format: "json", props: "labels|aliases", languages: "en", ids: ids.join("|") })}`, { hosts: [DATA], name: "Wikidata", timeoutMs: 8000, cf: edgeCache(86_400) });
  const plainTeam = (name) => name.replace(/\s(?:(?:wo)?men's )?national (?:\w+ ){1,3}team$/i, "");
  return ids.map((id) => ({ name: plainTeam(clean(named?.entities?.[id]?.labels?.en?.value, 100)), also: (named?.entities?.[id]?.aliases?.en ?? []).map(({ value }) => clean(value, 80)) })).filter(({ name }) => name);
}

// Lower case letters and digits alone, so that a comma or a question mark hides nothing.
export const plain = (text) => lower(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const has = (text, name) => { const inside = ` ${plain(text)} `; const wanted = plain(name); return wanted.length > 1 && inside.includes(` ${wanted} `); };
