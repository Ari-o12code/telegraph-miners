import { notFound } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";
import { CHAINS } from "../chain/chains.js";
import { MARKETS, poolsFor, readPool, whatIs } from "./onchain.js";

const HOST = "api.geckoterminal.com";
const NETWORKS = { ethereum: "eth", eth: "eth", base: "base", arbitrum: "arbitrum", optimism: "optimism", polygon: "polygon_pos", bsc: "bsc", bnb: "bsc", avalanche: "avax", solana: "solana", tron: "tron", gnosis: "xdai", linea: "linea", scroll: "scroll", blast: "blast", ton: "ton", sui: "sui-network" };
const NAMES = { eth: "Ethereum", base: "Base", arbitrum: "Arbitrum One", optimism: "OP Mainnet", polygon_pos: "Polygon", bsc: "BNB Smart Chain", avax: "Avalanche", solana: "Solana", tron: "Tron", xdai: "Gnosis Chain" };
const OWN = { eth: "ethereum", bnb: "bsc" };
export const networkIn = (text) => Object.keys(NETWORKS).find((name) => new RegExp(`\\b${name}\\b(?!\\s*\\/)`, "i").test(text)) ?? null;

const ask = (path) => whenFree(() => fetchJson(`https://${HOST}/api/v2/${path}`, { hosts: [HOST], name: "GeckoTerminal", timeoutMs: 6000, headers: { accept: "application/json" }, cf: edgeCache(300) }), [2000, 6000, 12_000]).then(({ status, data }) => (status === 404 ? null : data?.data ?? null));
const number = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

// A market by a name that isn't among the known contracts, from GeckoTerminal.
async function findListed({ address, words, network }) {
  const wanted = network ? NETWORKS[network] : null;
  const rows = (await ask(`search/pools?query=${encodeURIComponent(address ?? words)}${wanted ? `&network=${wanted}` : ""}&page=1`)) ?? [];
  let pools = rows.map(({ id, attributes: one }) => ({ network: id.slice(0, id.lastIndexOf("_")), address: one.address, name: one.name, volume: number(one.volume_usd?.h24), depth: number(one.reserve_in_usd), count: number(one.transactions?.h24?.buys) + number(one.transactions?.h24?.sells) }));
  if (wanted) pools = pools.filter((pool) => pool.network === wanted);
  const pair = !address && words.includes("/") ? words.toUpperCase().split("/") : null;
  const named = pair ? pools.filter(({ name }) => { const both = name.toUpperCase().split(/\s*\/\s*/).map((part) => part.replace(/\s+[\d.]+%$|^\$/g, "")); return pair.every((part) => both.includes(part) || both.includes(`W${part}`)); }) : pools;
  return pools.find((pool) => address && pool.address.toLowerCase() === address.toLowerCase()) ?? (named.length ? named : pools).sort((a, b) => b.volume - a.volume)[0] ?? null;
}
async function readListed(pool) {
  const rows = (await ask(`networks/${pool.network}/pools/${pool.address}/trades`).catch(() => null)) ?? [];
  const trades = rows.map(({ attributes: one }) => ({ wallet: one.tx_from_address, kind: one.kind, usd: number(one.volume_in_usd), at: Date.parse(one.block_timestamp) })).filter(({ wallet, usd }) => wallet && usd > 0);
  return { ...pool, where: NAMES[pool.network] ?? pool.network, unit: "$", hours: 24, trades, source: "GeckoTerminal" };
}

const quotesOn = (chain) => [MARKETS[chain].coin, CHAINS[chain].tokens.USDC, CHAINS[chain].tokens.USDT, CHAINS[chain].tokens.WETH].filter((one, i, all) => one && all.indexOf(one) === i);
// Busy tokens that the shared list leaves out.
const MORE = {
  base: { AERO: "0x940181a94a35a4569e4529a3cdfb74e38fd98631", CBBTC: "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf", DEGEN: "0x4ed4e862860bed51a9570b96d89af5e1b0efefed", BRETT: "0x532f27101965dd16442e59d40670faf5ebb142e4", VIRTUAL: "0x0b3e328455c4059eeb9e3f84b5543f74e24e7e1b" },
  bsc: { CAKE: "0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82", BTCB: "0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c", XRP: "0x1d2f0da169ceb9fc7b3144628db156f3f6c60dbe", DOGE: "0xba2ae424d960c26247dd6c32edc70b295c744c43" },
  optimism: { OP: "0x4200000000000000000000000000000000000042", VELO: "0x9560e827af36c94d2ac33a39bce1fe78631088db" },
  arbitrum: { GMX: "0xfc5a1a6eb076a2c7ad06ed22c90d7e710e35ad0a", MAGIC: "0x539bde0d7dbd336b79148aa742883198bbf60342" },
  ethereum: { CRV: "0xd533a949740bb3306d119cc777fa900ba034cd52", MKR: "0x9f8f72aa9304c8b593d555f12ef6589cc3a579a2", ENA: "0x57e114b691db790c35207b2e685d4a43181e6061", ONDO: "0xfaba6f8e4a5e8ab82f62fe7c39859fa577269be3", MOG: "0xaaee1a9723aadb7afa2810263653a34ba2c21c7a", SPX: "0xe0f63a424a4439cbe457d80e4f4b51ad25b2c56c", FLOKI: "0xcf0c122c6b73ff809c693db761e7baebe62b6a2e" },
};
const contractOf = (chain, symbol) => { const { tokens } = CHAINS[chain]; return tokens[symbol] ?? MORE[chain]?.[symbol] ?? tokens[`W${symbol}`] ?? (symbol === CHAINS[chain].coin || symbol === `W${CHAINS[chain].coin}` ? MARKETS[chain].coin : null); };

// The deepest pool, by what its quote token is worth. A coin counts as many dollars.
async function deepest(chain, token, quotes) {
  const pools = await poolsFor(chain, token, quotes);
  const stable = new Set([CHAINS[chain].tokens.USDC, CHAINS[chain].tokens.USDT].filter(Boolean));
  const weigh = ({ quote, held }) => (stable.has(quote) ? Number(held) / 10 ** (chain === "bsc" ? 18 : 6) : (Number(held) / 1e18) * (quote === MARKETS.bsc.coin ? 700 : 3000));
  return pools.sort((a, b) => weigh(b) - weigh(a))[0] ?? null;
}

const read = async (chain, address, tokens) => ({ ...(await readPool(chain, { address, tokens })), address, where: CHAINS[chain].name, source: "the chain's own logs" });

export async function findMarket({ address, words, network }) {
  const named = network ? OWN[network] ?? network : null;
  const chains = named ? (MARKETS[named] ? [named] : []) : Object.keys(MARKETS);
  if (address?.startsWith("0x")) {
    const looks = await Promise.all(chains.map((chain) => whatIs(chain, address).then((found) => ({ chain, ...found })).catch(() => null)));
    const found = looks.find((one) => one && ["pool", "token", "collection"].includes(one.kind));
    if (found?.kind === "pool") return read(found.chain, address, found.tokens);
    if (found?.kind === "collection") return { collection: true, chain: found.chain, address };
    if (found) {
      const pool = await deepest(found.chain, address, quotesOn(found.chain));
      if (pool) return read(found.chain, pool.address, (await whatIs(found.chain, pool.address)).tokens);
    } else if (looks.every((one) => one?.kind === "wallet")) return { wallet: true, address };
  } else if (!address) {
    const parts = words.toUpperCase().split(/[/\s]+/).filter(Boolean).slice(0, 2);
    for (const chain of chains) {
      const token = contractOf(chain, parts[0]);
      const quote = parts[1] ? contractOf(chain, parts[1] === "USD" ? "USDC" : parts[1]) : null;
      if (!token || (parts[1] && !quote)) continue;
      const pool = await deepest(chain, token, quote ? [quote] : quotesOn(chain));
      if (pool) return read(chain, pool.address, (await whatIs(chain, pool.address)).tokens);
    }
  }
  const listed = await findListed({ address, words, network });
  if (!listed) throw notFound(`No on-chain market was found for ${(address ?? words).slice(0, 60)}. Send the pool's address, or describe the trades.`);
  const own = Object.keys(NETWORKS).find((name) => MARKETS[name] && NETWORKS[name] === listed.network);
  if (own && /^0x[0-9a-f]{40}$/i.test(listed.address)) {
    const found = await whatIs(own, listed.address).catch(() => null);
    if (found?.kind === "pool") { const live = await read(own, listed.address, found.tokens).catch(() => null); if (live?.trades.length) return live; }
  }
  return readListed(listed);
}
