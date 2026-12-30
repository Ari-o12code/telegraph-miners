import { TtlCache } from "../../lib/cache.js";
import { notFound } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";

const HOST = "api.coinlore.net";
const ask = (path, seconds) => whenFree(() => fetchJson(`https://${HOST}/api/${path}`, { hosts: [HOST], name: "CoinLore", timeoutMs: 9000, maxBytes: 1_000_000, cf: edgeCache(seconds) }), [600, 1500]).then(({ data }) => data);
const shelf = new TtlCache();
const plain = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const ALIAS = { bnb: "binance coin", polygon: "polygon", matic: "polygon", avalanche: "avalanche", avax: "avalanche", ripple: "xrp", ton: "toncoin", hype: "hyperliquid", shib: "shiba inu", "usd coin": "usdc", tether: "tether", stellar: "stellar", wrapped: "wrapped bitcoin" };
// Coins whose names are everyday words or company names need a word about crypto beside them.
const SHY = /^(?:compound|maker|near|link|gas|sand|flow|mask|one|sun|just|core|cake|ape|pepe|sui|ton|uni|dash|trust|time|orca|space|mog|cat|dog|rose|celo|chain|token|coin|usd|gold|stacks|stellar|cosmos|optimism|arbitrum|render|graph|the graph|story|worldcoin|quant|theta|harmony|ontology|algorand|sei|jupiter|official trump|trump|first digital usd|dai|leo|okb|kaspa|beam|blur|ark|ren|storm|status|metal|loom|chai|request|civic|bancor|enjin|gala|immutable|illuvium|ethena|ondo|pendle|morpho|aave|lido|ape and pepe|strategy)$/i;
export const CRYPTO = /\b(?:crypto\w*|coins?|tokens?|blockchains?|altcoins?|stable ?coins?|defi|circulating|max(?:imum)? supply|fully diluted|fdv|24[- ]?h(?:ours?|r)?|dominance)\b/i;

const pages = (name, starts) => shelf.get(name, 10 * 60_000, async () => (await Promise.all(starts.map((start) => ask(`tickers/?start=${start}&limit=100`, 600).catch(() => null)))).flatMap((page) => page?.data ?? []).map(({ id, symbol, name, rank }) => ({ id, symbol, name, rank: Number(rank), key: plain(name) })));
const top = () => pages("top", [0, 100, 200]);
// A smaller coin named by itself, by its name or its symbol.
export async function coinNamed(name) {
  const [, before = name, symbol = null] = name.match(/^(.*?)\s*\(\$?([A-Za-z0-9.]{2,12})\)$/) ?? [];
  const goal = plain(before.replace(/\b(?:coin|token|crypto\w*)$/i, ""));
  const same = (coin) => (goal && (coin.key === goal || coin.key === `${goal} coin` || coin.key === `${goal} token` || coin.key === ALIAS[goal])) || (symbol && coin.symbol === symbol.toUpperCase()) || (/^\$?[A-Z0-9]{2,12}$/.test(before) && coin.symbol === before.replace("$", ""));
  for (const list of [top, () => pages("next", [300, 400, 500, 600]), () => pages("last", [700, 800, 900, 1000])]) { const found = (await list()).filter(same).sort((a, b) => a.rank - b.rank)[0]; if (found) return found; }
  return null;
}

// The coins that a text names, best ranked first, each with where it stands in the text.
export async function coinsIn(text, { sure = false } = {}) {
  const list = await top();
  const said = ` ${plain(text)} `;
  const crypto = sure || CRYPTO.test(text);
  const found = [];
  for (const coin of list) {
    const names = [coin.key, ...Object.entries(ALIAS).filter(([, full]) => full === coin.key).map(([alias]) => alias)];
    const name = names.find((one) => one.length > 2 && said.includes(` ${one} `) && (crypto || !SHY.test(one)));
    const symbol = new RegExp(`(?:^|[^\\p{L}\\d])\\$?${coin.symbol.replace(/[^A-Za-z0-9]/g, "\\$&")}(?![\\p{L}\\d])`, "u").test(text) && coin.symbol.length > 1 && (crypto || (coin.rank <= 40 && !SHY.test(coin.symbol)) || text.trim().replace(/^\$/, "") === coin.symbol);
    if (name || symbol) found.push({ ...coin, at: name ? said.indexOf(` ${name} `) : said.indexOf(` ${plain(coin.symbol)} `), size: name?.length ?? coin.symbol.length });
  }
  // A longer name covers a shorter one inside it, and one symbol means its biggest coin.
  const kept = found.filter((one) => !found.some((two) => two !== one && ((two.size > one.size && two.at <= one.at && two.at + two.size >= one.at + one.size) || (two.at === one.at && two.size === one.size && two.rank < one.rank))));
  return kept.sort((a, b) => a.at - b.at).slice(0, 5);
}

const number = (value) => (value === "" || value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value));
export async function coinFigures(coins) {
  const rows = await ask(`ticker/?id=${coins.map(({ id }) => id).join(",")}`, 60);
  if (!Array.isArray(rows) || !rows.length) throw notFound(`CoinLore has no figures for ${coins.map(({ name }) => name).join(", ")}.`);
  return coins.map(({ id }) => rows.find((row) => row.id === id)).filter(Boolean).map((row) => ({ name: row.name, symbol: row.symbol, rank: Number(row.rank), price: number(row.price_usd), cap: number(row.market_cap_usd), volume: number(row.volume24), hour: number(row.percent_change_1h), day: number(row.percent_change_24h), week: number(row.percent_change_7d), supply: number(row.csupply), total: number(row.tsupply), most: number(row.msupply) }));
}
export async function wholeMarket() {
  const [row] = (await ask("global/", 120)) ?? [];
  return row ? { cap: number(row.total_mcap), volume: number(row.total_volume), bitcoin: number(row.btc_d), ether: number(row.eth_d), change: number(row.mcap_change) } : null;
}
export const topCoins = top;
