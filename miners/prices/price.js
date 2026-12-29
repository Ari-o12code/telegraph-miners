import { notCovered, unavailable } from "../../lib/errors.js";
import { minute, readFeed } from "../../lib/feeds.js";
import { ROWS } from "./feeds.js";

const FEEDS = new Map();
for (const row of ROWS.trim().split("\n")) {
  const [symbol, chain, proxy, decimals, heartbeat] = row.split("|");
  const key = symbol.toUpperCase();
  if (!FEEDS.has(key)) FEEDS.set(key, []);
  FEEDS.get(key).push({ symbol, chain, proxy, decimals: Number(decimals), heartbeat: Number(heartbeat) });
}

const NAMES = {
  bitcoin: "BTC", xbt: "BTC", ethereum: "ETH", ether: "ETH", solana: "SOL", ripple: "XRP", "binance coin": "BNB", binancecoin: "BNB", "bnb chain": "BNB", dogecoin: "DOGE", cardano: "ADA", avalanche: "AVAX", polkadot: "DOT", chainlink: "LINK",
  polygon: "POL", litecoin: "LTC", "bitcoin cash": "BCH", stellar: "XLM", "stellar lumens": "XLM", tron: "TRX", toncoin: "TON", "shiba inu": "SHIB", uniswap: "UNI", cosmos: "ATOM", monero: "XMR", "ethereum classic": "ETC", filecoin: "FIL",
  "near protocol": "NEAR", aptos: "APT", arbitrum: "ARB", optimism: "OP", maker: "MKR", makerdao: "MKR", algorand: "ALGO", hedera: "HBAR", "hedera hashgraph": "HBAR", "internet computer": "ICP", injective: "INJ", celestia: "TIA", "lido dao": "LDO", lido: "LDO", "the graph": "GRT", graph: "GRT",
  "the sandbox": "SAND", sandbox: "SAND", decentraland: "MANA", "axie infinity": "AXS", curve: "CRV", "curve dao": "CRV", "curve dao token": "CRV", compound: "COMP", synthetix: "SNX", yearn: "YFI", "yearn finance": "YFI", "yearn.finance": "YFI", sushiswap: "SUSHI", balancer: "BAL", tezos: "XTZ", zcash: "ZEC", dash: "DASH", tether: "USDT",
  "usd coin": "USDC", "usd-coin": "USDC", "circle usd": "USDC", "paypal usd": "PYUSD", "ethena usde": "USDE", "ethena": "ENA", "pax gold": "PAXG", "wrapped bitcoin": "WBTC", "wrapped btc": "WBTC", weth: "ETH", "wrapped ether": "ETH", "wrapped ethereum": "ETH", "staked ether": "STETH", "lido staked ether": "STETH", "wrapped steth": "WSTETH", "coinbase wrapped btc": "CBBTC", "coinbase wrapped bitcoin": "CBBTC",
  hyperliquid: "HYPE", bittensor: "TAO", sei: "SEI", sui: "SUI", mantle: "MNT", pancakeswap: "CAKE", jupiter: "JUP", jito: "JTO", "pyth network": "PYTH", starknet: "STRK", worldcoin: "WLD", thorchain: "RUNE", "ether.fi": "ETHFI", kaia: "KAIA", celo: "CELO", floki: "FLOKI", bonk: "BONK", dogwifhat: "WIF", "ondo usdy": "USDY", basic: "BAT", "basic attention token": "BAT", chiliz: "CHZ", quant: "QNT", theta: "THETA",
  "theta network": "THETA", "fetch.ai": "FET", "artificial superintelligence alliance": "FET", venus: "XVS", ontology: "ONT", conflux: "CFX", apecoin: "APE", immutable: "IMX", "immutable x": "IMX", convex: "CVX", "convex finance": "CVX", "rocket pool": "RPL", gnosis: "GNO", aerodrome: "AERO", "aerodrome finance": "AERO", virtuals: "VIRTUAL", "virtuals protocol": "VIRTUAL", layerzero: "ZRO", "0x": "ZRX", "0x protocol": "ZRX", stacks: "STX", ronin: "RON", cronos: "CRO",
  "first digital usd": "FDUSD", trueusd: "TUSD", "euro coin": "EURC", "ripple usd": "RLUSD", "official trump": "TRUMP", "world liberty financial": "WLFI", "pump.fun": "PUMP", berachain: "BERA", monad: "MON", plasma: "XPL", megaeth: "MEGA", story: "IP", pendle: "PENDLE", morpho: "MORPHO", arweave: "AR", "xdc network": "XDC", axelar: "AXL", astar: "ASTR", usds: "USDS", "sky dollar": "USDS", sky: "SKY", polygon_matic: "MATIC",
};
// Words that are also symbols, so they count only when the whole input is the symbol.
const WORDS = new Set(["THE", "U", "AB", "GAS", "TREE", "HOME", "WELL", "CORE", "MASK", "AMP", "MAGIC", "NEAR", "SAND", "TON", "LIT", "MEGA", "JOE", "MEME", "QI", "WOO", "SKY", "DASH", "APE", "OP", "AR", "MON", "SPELL", "LINK", "COMP", "ENS", "MOG", "DOT", "MOB", "PUMP", "STORY", "SKY", "CAKE", "BAT"]);

const clean = (text) => text.toLowerCase().replace(/[$?!"'`]/g, "").replace(/\s+/g, " ").trim();
const known = (word) => (FEEDS.has(word.toUpperCase()) ? word.toUpperCase() : Object.hasOwn(NAMES, word) ? NAMES[word] : null);

export function parseSymbol(text) {
  const whole = clean(text).replace(/[/:_ -]*(?:usdt?|us dollars?|dollars?)$/, (end, at) => (at === 0 ? end : "")).trim();
  const plain = known(whole);
  if (plain) return plain;
  const inside = text.match(/\(\s*\$?([A-Za-z0-9.]{1,12})\s*\)/)?.[1];
  if (inside && known(inside.toLowerCase())) return known(inside.toLowerCase());
  const ticker = text.match(/\$([A-Za-z][A-Za-z0-9]{0,11})\b/)?.[1];
  if (ticker && known(ticker.toLowerCase())) return known(ticker.toLowerCase());
  const pair = clean(text).match(/\b([a-z0-9]{2,12})\s?[/-]\s?usd[tc]?\b/)?.[1];
  if (pair && known(pair)) return known(pair);
  const loose = ` ${clean(text).replace(/[^a-z0-9. ]+/g, " ").replace(/\.(?= |$)/g, "")} `;
  const names = Object.keys(NAMES).filter((name) => loose.includes(` ${name} `)).sort((a, b) => b.length - a.length);
  if (names.length > 0) return NAMES[names[0]];
  const shouted = (text.match(/\b[A-Z0-9]{1,12}\b/g) ?? []).filter((word) => FEEDS.has(word) && !/^(?:USD|A|I|U|\d+)$/.test(word));
  const picks = shouted.length > 1 ? shouted.filter((word) => !/^USD[TC]$/.test(word)) : shouted;
  if (picks.length > 0) return picks[0];
  const lower = loose.trim().split(" ").find((word) => FEEDS.has(word.toUpperCase()) && !WORDS.has(word.toUpperCase()) && word.length > 2);
  if (lower) return lower.toUpperCase();
  throw notCovered(`I have no on-chain price feed for ${text.slice(0, 40)}.`);
}

export function money(value) {
  const amount = Number(value);
  if (amount >= 1000) return `$${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `$${amount >= 1 ? amount.toFixed(amount >= 100 ? 2 : 4) : Number(amount.toPrecision(5)).toLocaleString("en-US", { maximumFractionDigits: 12 })}`;
}

export async function price({ symbol: text }) {
  const key = parseSymbol(text);
  if (!FEEDS.has(key)) throw notCovered(`I have no on-chain price feed for ${key}.`);
  let last;
  for (const feed of FEEDS.get(key)) {
    try {
      const { value, updated, network, block } = await readFeed(feed);
      return {
        symbol: feed.symbol, price_usd: Number(value), currency: "USD", updated_at: updated, network, feed: feed.proxy, block,
        source: `Chainlink ${feed.symbol}/USD feed on ${network}`,
        answer: `1 ${feed.symbol} is ${money(value)}. That is Chainlink's ${feed.symbol}/USD price on ${network}, last updated ${minute(updated)}.`,
      };
    } catch (error) {
      last = error;
    }
  }
  throw last ?? unavailable("No feed answered. Try again shortly.");
}
