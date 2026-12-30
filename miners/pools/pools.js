import { PublicError, badInput, notCovered, notFound, unavailable } from "../../lib/errors.js";
import { fetchJson, whenFree } from "../../lib/upstream.js";
import { findPair, latest, title as projectTitle } from "../../lib/llama.js";
import { CHAINS } from "../chain/chains.js";
import { pairOnChain, poolOnChain, quiet } from "./onchain.js";

const GECKO = "api.geckoterminal.com";
const DEX = "api.dexscreener.com";
const net = (name, gecko, dex, known, ...names) => ({ name, gecko, dex, known: CHAINS[known], tokens: CHAINS[known]?.tokens ?? {}, names });
const NETWORKS = [
  net("Ethereum", "eth", "ethereum", "ethereum", "ethereum", "eth", "mainnet", "ethereum mainnet"),
  net("Base", "base", "base", "base", "base", "base mainnet"),
  net("Arbitrum One", "arbitrum", "arbitrum", "arbitrum", "arbitrum", "arbitrum one", "arb"),
  net("OP Mainnet", "optimism", "optimism", "optimism", "optimism", "op mainnet", "op"),
  net("Polygon", "polygon_pos", "polygon", "polygon", "polygon", "polygon pos", "matic", "pol"),
  net("BNB Smart Chain", "bsc", "bsc", "bsc", "bsc", "bnb", "bnb chain", "bnb smart chain", "binance smart chain"),
  net("Avalanche", "avax", "avalanche", "avalanche", "avalanche", "avax", "avalanche c-chain"),
  net("Gnosis Chain", "xdai", "gnosischain", "gnosis", "gnosis", "gnosis chain", "xdai"),
  { ...net("Solana", "solana", "solana", null, "solana", "sol", "solana mainnet"), tokens: { SOL: "So11111111111111111111111111111111111111112", USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB" } },
];
const EVM = /^0x(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const VENUES = ["uniswap", "sushiswap", "pancakeswap", "curve", "balancer", "aerodrome", "velodrome", "camelot", "quickswap", "raydium", "orca", "meteora", "traderjoe", "maverick", "fluid"];
const SAME = { WSOL: "SOL", ETH: "WETH", BTC: "WBTC", BNB: "WBNB", POL: "WPOL", MATIC: "WPOL", WMATIC: "WPOL", AVAX: "WAVAX" };

export function parseNetwork(text) {
  const name = text.toLowerCase().replace(/ (?:network|blockchain|chain)$/, (word) => (text.toLowerCase().startsWith("bnb") || text.toLowerCase().startsWith("gnosis") ? word : "")).trim();
  const found = NETWORKS.find(({ names }) => names.includes(name));
  if (!found) throw notCovered(`I read pools on ${NETWORKS.map((item) => item.name).join(", ")}, not ${text.slice(0, 40)}.`);
  return found;
}

const symbol = (text) => {
  const plain = text.toUpperCase().replace(/^\$/, "").replace(/₮/g, "T").replace(/^USDT0$/, "USDT");
  return Object.hasOwn(SAME, plain) ? SAME[plain] : plain;
};

// A pool in words: "USDC/WETH 0.05% on Uniswap v3".
export function parsePair(text) {
  const pair = text.match(/([A-Za-z0-9$.₮]{2,15})\s*(?:\/|-|–|\band\b)\s*([A-Za-z0-9$.₮]{2,15})/i);
  if (!pair) throw badInput("Send a pool address, or two tokens such as USDC/WETH 0.05%.");
  const lower = text.toLowerCase().replace(/sushi\b/, "sushiswap").replace(/pancake\b/, "pancakeswap").replace(/trader joe/, "traderjoe");
  const fee = lower.match(/(\d+(?:\.\d+)?)\s*%/)?.[1] ?? null;
  const bps = fee === null ? lower.match(/(\d+)\s*bps?\b/)?.[1] : null;
  return { tokens: [symbol(pair[1]), symbol(pair[2])], fee: fee !== null ? Number(fee) : bps ? Number(bps) / 100 : null, venue: VENUES.find((name) => lower.includes(name)) ?? null, version: lower.match(/\bv([1-4])\b/)?.[1] ?? null };
}

const money = (value) => `$${Math.round(value).toLocaleString("en-US")}`;
const amount = (value) => {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isFinite(number) || number < 0) throw unavailable("The pool data has no readable liquidity figure, so I can't tell.");
  return number;
};
const name = (text) => (typeof text === "string" ? text.replace(/[^\p{L}\p{N}\p{S}\p{P} ]/gu, "").slice(0, 60) : null);

const count = (value) => value.toLocaleString("en-US", { maximumFractionDigits: value >= 1000 ? 0 : 4 });
const figure = (value) => { const number = value === null || value === undefined || value === "" ? NaN : Number(value); return Number.isFinite(number) && number > 0 ? number : null; };
// Token amounts on each side, as DexScreener lists them.
const sidesOf = ({ baseToken, quoteToken, liquidity }) => [[baseToken?.symbol, liquidity?.base], [quoteToken?.symbol, liquidity?.quote]].map(([token, held]) => ({ symbol: name(token), held: figure(held) }));

function tell(network, { address, title, venue, usd, source, chosen, sides = [], volume = null, at = new Date().toISOString() }) {
  const known = sides.length > 1 && sides.every(({ symbol: token, held }) => token && held);
  const parts = known ? sides.map(({ symbol: token, held }) => `${count(held)} ${token}`) : [];
  const more = `${known ? ` It is made up of ${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}.` : ""}${volume ? ` The pool traded ${money(volume)} in the last 24 hours.` : ""}`;
  return {
    pool: address, name: title, chain: network.name, venue, liquidity_usd: Number(usd.toFixed(2)), ...(known && { tokens: Object.fromEntries(sides.map(({ symbol: token, held }) => [token, held])) }), ...(volume && { volume_24h_usd: Number(volume.toFixed(2)) }), source, as_of: at,
    answer: `The ${title ?? "trading"} pool${venue ? ` on ${venue}` : ""} (${network.name}) holds ${money(usd)} of liquidity, from ${source} at ${at.slice(0, 16).replace("T", " ")} UTC.${more}${chosen ?? ""}`,
  };
}

// Both sources count calls by address. When one says it is busy, the chain itself is asked, and then they are asked again.
export const patience = { pauses: [3000, 8000], extra: 2500 };
const OWN = "its own balances at DefiLlama's prices";
const gecko = async (path) => (await fetchJson(`https://${GECKO}/api/v2/${path}`, { name: "GeckoTerminal", hosts: [GECKO], headers: { accept: "application/json" }, maxBytes: 400_000 })).data;
const venueOf = (pool) => name(pool.relationships?.dex?.data?.id)?.replaceAll("_", " ") ?? null;

async function byAddress(network, address) {
  let down = null;
  // The chain knows how much of each token the pool holds, which GeckoTerminal leaves out.
  const own = network.known && address.length === 42 ? poolOnChain(network, address) : null;
  const held = own?.catch(() => null);
  let timer;
  const soon = () => Promise.race([held, new Promise((resolve) => { timer = setTimeout(resolve, patience.extra, null); })]).finally(() => clearTimeout(timer));
  try {
    const pool = (await gecko(`networks/${network.gecko}/pools/${address}`))?.data;
    if (pool?.attributes?.address?.toLowerCase() === address.toLowerCase()) return tell(network, { address: pool.attributes.address, title: name(pool.attributes.name), venue: venueOf(pool), usd: amount(pool.attributes.reserve_in_usd), sides: (await soon())?.sides, volume: figure(pool.attributes.volume_usd?.h24), source: "GeckoTerminal" });
  } catch (error) {
    down = error;
  }
  if (down && own) {
    const found = await own.catch(quiet);
    if (found) return tell(network, { ...found, source: OWN });
  }
  const { data } = await fetchJson(`https://${DEX}/latest/dex/pairs/${network.dex}/${address}`, { name: "DexScreener", hosts: [DEX], maxBytes: 200_000 });
  const pair = data?.pairs?.find?.((item) => item?.pairAddress?.toLowerCase() === address.toLowerCase());
  if (pair) return tell(network, { address: pair.pairAddress, title: name(`${pair.baseToken?.symbol} / ${pair.quoteToken?.symbol}`), venue: name(pair.dexId), usd: amount(pair.liquidity?.usd), sides: sidesOf(pair), volume: figure(pair.volume?.h24), source: "DexScreener" });
  if (down) throw down;
  throw notFound(`Neither GeckoTerminal nor DexScreener lists a pool at ${address} on ${network.name}.`);
}

// For a symbol I don't know, several tokens sharing it means I can't tell which is meant.
function oneMeaning(network, asked, addresses) {
  const known = new Set(Object.values(network.tokens).map((address) => address.toLowerCase()));
  const strangers = new Set(addresses.map((address) => address.toLowerCase()).filter((address) => !known.has(address)));
  if (strangers.size > asked.tokens.filter((token) => !Object.hasOwn(network.tokens, token)).length) throw notCovered(`More than one token on ${network.name} uses that name. Send the pool's address.`);
}

const idOf = (pool, side) => pool.relationships?.[side]?.data?.id?.split("_").at(-1)?.toLowerCase();

async function listedPools(network, text, asked) {
  const known = asked.tokens.filter((token) => Object.hasOwn(network.tokens, token)).map((token) => `/token-pairs/v1/${network.dex}/${network.tokens[token]}`);
  const paths = [...known, `/latest/dex/search?${new URLSearchParams({ q: asked.tokens.join(" ") })}`];
  let answered = 0;
  const lists = await Promise.all(paths.map((path) => fetchJson(`https://${DEX}${path}`, { name: "DexScreener", hosts: [DEX], maxBytes: 400_000 }).then(({ data }) => {
    answered += 1;
    return Array.isArray(data) ? data : data?.pairs ?? [];
  }, () => [])));
  const pairs = [...new Map(lists.flat().filter(Boolean).map((pair) => [pair.pairAddress, pair])).values()];
  const genuine = ({ symbol: text = "", address = "" }) => { const side = symbol(text); return !Object.hasOwn(network.tokens, side) || network.tokens[side].toLowerCase() === address.toLowerCase(); };
  const fits = pairs.filter((pair) => {
    const sides = [pair?.baseToken, pair?.quoteToken].map((token) => symbol(token?.symbol ?? ""));
    return pair?.chainId === network.dex && [0, 1].some((i) => sides[0] === asked.tokens[i] && sides[1] === asked.tokens[1 - i]) && genuine(pair.baseToken) && genuine(pair.quoteToken) && Number.isFinite(pair.liquidity?.usd)
      && (!asked.venue || String(pair.dexId).includes(asked.venue)) && (!asked.version || !pair.labels?.some((label) => /^v\d$/.test(label)) || pair.labels.includes(`v${asked.version}`));
  });
  if (fits.length === 0) throw answered === 0 ? unavailable("DexScreener is not answering. Try again shortly.") : notFound(`I found no ${text.slice(0, 60)} pool on ${network.name}. Send the pool's address.`);
  oneMeaning(network, asked, fits.flatMap(({ baseToken, quoteToken }) => [baseToken.address, quoteToken.address]));
  const [best] = fits.sort((a, b) => b.liquidity.usd - a.liquidity.usd);
  return tell(network, { address: best.pairAddress, title: name(`${best.baseToken.symbol} / ${best.quoteToken.symbol}`), venue: name(best.dexId), usd: best.liquidity.usd, sides: sidesOf(best), volume: figure(best.volume?.h24), source: "DexScreener", chosen: fits.length > 1 ? ` ${fits.length} pools fit that name, and this is the deepest.` : "" });
}

// DefiLlama's hourly figure for a pool of $400,000 or more.
async function fromList(network, asked) {
  const listed = findPair({ ...asked, chain: network.name });
  if (!listed) return null;
  const { tvlUsd, timestamp } = await latest(listed.id);
  const pair = `${listed.symbol.replaceAll("-", "/")}${/[\d.]+%/.test(listed.note) ? ` ${listed.note.match(/[\d.]+%/)[0]}` : ""}`;
  return tell(network, { address: null, title: pair, venue: projectTitle(listed.project), usd: amount(tvlUsd), source: "DefiLlama", at: new Date(timestamp).toISOString(), chosen: listed.others > 0 ? ` ${listed.others + 1} listed pools fit that name, and this is the largest.` : "" });
}

// DexScreener lists more pools for a known token, and GeckoTerminal knows fee tiers.
async function byName(network, text) {
  const asked = parsePair(text);
  const listed = await fromList(network, asked).catch((error) => { if (!(error instanceof PublicError)) throw error; return null; });
  if (listed) return listed;
  try {
    return await searched(network, text, asked);
  } catch (error) {
    if (!(error instanceof PublicError) || error.status !== 503) throw error;
    const found = await pairOnChain(network, asked).catch(quiet);
    if (!found) throw error;
    return tell(network, { ...found, source: OWN, chosen: found.count > 1 ? ` It is the largest of ${found.count} pools I found for that pair.` : "" });
  }
}

async function searched(network, text, asked) {
  if (asked.fee !== null) return namedPools(network, text, asked);
  try {
    return await listedPools(network, text, asked);
  } catch (error) {
    if (error.status === 422) throw error;
    return namedPools(network, text, asked).catch((later) => { throw later.status === 404 && error.status === 503 ? error : later; });
  }
}

async function namedPools(network, text, asked) {
  const query = new URLSearchParams({ query: asked.tokens.join(" "), network: network.gecko, page: "1" });
  const pools = (await gecko(`search/pools?${query}`))?.data;
  if (!Array.isArray(pools)) throw unavailable("GeckoTerminal's answer has changed, so I can't read it safely.");
  const fits = pools.filter((pool) => {
    const [pair, fee] = String(pool.attributes?.name ?? "").split(/\s+(?=[\d.]+%$)/);
    const sides = pair.split(" / ").map(symbol);
    if (sides.length !== 2 || ![0, 1].some((i) => sides[0] === asked.tokens[i] && sides[1] === asked.tokens[1 - i])) return false;
    // Anyone can name a token USDC, so a known symbol must sit at its known address.
    if (["base_token", "quote_token"].some((side, i) => Object.hasOwn(network.tokens, sides[i]) && idOf(pool, side) !== network.tokens[sides[i]].toLowerCase())) return false;
    if (asked.fee !== null && Number(fee?.slice(0, -1)) !== asked.fee) return false;
    const venue = pool.relationships?.dex?.data?.id ?? "";
    return (!asked.venue || venue.replaceAll("-", "").includes(asked.venue)) && (!asked.version || !/v\d/.test(venue) || venue.includes(`v${asked.version}`));
  });
  if (fits.length === 0) throw notFound(`I found no ${text.slice(0, 60)} pool on ${network.name}. Send the pool's address.`);
  oneMeaning(network, asked, fits.flatMap((pool) => ["base_token", "quote_token"].map((side) => idOf(pool, side))));
  const [best] = fits.sort((a, b) => Number(b.attributes.reserve_in_usd) - Number(a.attributes.reserve_in_usd));
  return tell(network, { address: best.attributes.address, title: name(best.attributes.name), venue: venueOf(best), usd: amount(best.attributes.reserve_in_usd), volume: figure(best.attributes.volume_usd?.h24), source: "GeckoTerminal", chosen: fits.length > 1 ? ` ${fits.length} pools fit that name, and this is the deepest.` : "" });
}

export async function readPool({ pool, chain }) {
  const network = parseNetwork(chain);
  const address = pool.match(/0x[0-9a-f]{40,64}\b/i)?.[0] ?? pool.trim();
  if (network.gecko === "solana" ? BASE58.test(address) : EVM.test(address)) return whenFree(() => byAddress(network, address), patience.pauses);
  if (/^0x/i.test(address)) throw badInput("pool must be a 0x address with 40 hex digits, or 64 for a Uniswap v4 pool.");
  return whenFree(() => byName(network, pool), patience.pauses);
}
