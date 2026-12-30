import { notFound } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";

const HOST = "api.geckoterminal.com";
const NETWORKS = { ethereum: "eth", eth: "eth", base: "base", arbitrum: "arbitrum", optimism: "optimism", polygon: "polygon_pos", bsc: "bsc", bnb: "bsc", avalanche: "avax", solana: "solana", tron: "tron", gnosis: "xdai", linea: "linea", scroll: "scroll", blast: "blast", ton: "ton", sui: "sui-network" };
export const NAMES = { eth: "Ethereum", base: "Base", arbitrum: "Arbitrum One", optimism: "OP Mainnet", polygon_pos: "Polygon", bsc: "BNB Smart Chain", avax: "Avalanche", solana: "Solana", tron: "Tron", xdai: "Gnosis Chain" };
export const networkIn = (text) => Object.keys(NETWORKS).find((name) => new RegExp(`\\b${name}\\b`, "i").test(text)) ?? null;

const ask = (path) => whenFree(() => fetchJson(`https://${HOST}/api/v2/${path}`, { hosts: [HOST], name: "GeckoTerminal", timeoutMs: 8000, headers: { accept: "application/json" }, cf: edgeCache(120) }), [1500, 4000, 9000, 15_000, 20_000]).then(({ status, data }) => (status === 404 ? null : data?.data ?? null));

const number = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const shape = ({ id, attributes: one }) => {
  const day = one.transactions?.h24 ?? {};
  const [volume, depth] = [number(one.volume_usd?.h24), number(one.reserve_in_usd)];
  const traders = number(day.unique_traders) || number(day.buyers) + number(day.sellers);
  return { network: id.slice(0, id.lastIndexOf("_")), address: one.address, name: one.name, volume, depth, trades: number(day.buys) + number(day.sells), traders, turnover: depth > 0 ? volume / depth : 0, each: traders > 0 ? (number(day.buys) + number(day.sells)) / traders : 0 };
};

// The busiest pool for an address, a pair or a token's name.
export async function findPool({ address, words, network }) {
  const wanted = network ? NETWORKS[network] : null;
  const rows = (await ask(`search/pools?query=${encodeURIComponent(address ?? words)}${wanted ? `&network=${wanted}` : ""}&page=1`)) ?? [];
  let pools = rows.map(shape);
  if (wanted) pools = pools.filter((pool) => pool.network === wanted);
  const own = address && pools.find((pool) => pool.address.toLowerCase() === address.toLowerCase());
  const pair = !address && words.includes("/") ? words.toUpperCase().split("/").map((part) => part.trim()) : null;
  const named = pair ? pools.filter(({ name }) => { const both = name.toUpperCase().split(/\s*\/\s*/).map((part) => part.replace(/\s+[\d.]+%$/, "")); return pair.every((part) => both.includes(part) || both.includes(`W${part}`)); }) : pools;
  const found = own || [...(named.length ? named : pools)].sort((a, b) => b.volume - a.volume)[0];
  if (!found) throw notFound(`No on-chain market was found for ${(address ?? words).slice(0, 60)}. Send the pool's address, or describe the trades.`);
  return found;
}

export async function tradesOf({ network, address }) {
  const rows = (await ask(`networks/${network}/pools/${address}/trades`)) ?? [];
  return rows.map(({ attributes: one }) => ({ wallet: one.tx_from_address, kind: one.kind, usd: number(one.volume_in_usd), at: Date.parse(one.block_timestamp) })).filter(({ wallet, usd }) => wallet && usd > 0);
}
