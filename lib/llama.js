import { notFound, unavailable } from "./errors.js";
import { LISTED } from "./listed.js";
import { edgeCache, fetchText, whenFree } from "./upstream.js";

const HOST = "yields.llama.fi";
const MAX_AGE_MS = 3 * 86_400_000;

let rows;
const all = () => (rows ??= LISTED.split("\n").map((line) => {
  const [id, project, chain, symbol, note, many] = line.split("|");
  return { id, project, chain, symbol, note, many: many === "m" };
}));

const squash = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "");
const CHAINS = {
  eth: "ethereum", mainnet: "ethereum", ethereummainnet: "ethereum", ethmainnet: "ethereum", ethereuml1: "ethereum", 1: "ethereum", basemainnet: "base", basel2: "base", 8453: "base", arb: "arbitrum", arbitrumone: "arbitrum", 42161: "arbitrum",
  op: "opmainnet", optimism: "opmainnet", optimismmainnet: "opmainnet", 10: "opmainnet", matic: "polygon", pol: "polygon", polygonpos: "polygon", polygonmainnet: "polygon", 137: "polygon", bnb: "bsc", bnbchain: "bsc", bnbsmartchain: "bsc", binance: "bsc", binancesmartchain: "bsc", 56: "bsc",
  avax: "avalanche", avalanchecchain: "avalanche", 43114: "avalanche", xdai: "gnosis", gnosischain: "gnosis", 100: "gnosis", sol: "solana", solanamainnet: "solana", hyperliquid: "hyperliquidl1", hyperevm: "hyperliquidl1", robinhood: "robinhoodchain", plume: "plumemainnet", zksync: "zksyncera",
};
export function chainName(text) {
  const name = squash(text.toLowerCase().replace(/^the /, "").replace(/ (?:network|blockchain|l[12])$/, ""));
  const wanted = Object.hasOwn(CHAINS, name) ? CHAINS[name] : name;
  return all().find(({ chain }) => squash(chain) === wanted)?.chain ?? null;
}

// Short names that people use, then DefiLlama's own.
const PROJECTS = {
  aave: "aave-v3", compound: "compound-v3", compoundiii: "compound-v3", comet: "compound-v3", maker: "sky-lending", makerdao: "sky-lending", sky: "sky-lending", skysavings: "sky-lending", skysavingsrate: "sky-lending", susds: "sky-lending", dsr: "sky-lending", daisavingsrate: "sky-lending",
  spark: "sparklend", sparkprotocol: "sparklend", morpho: "morpho-blue", kamino: "kamino-lend", ethena: "ethena-usde", etherfi: "ether.fi-stake", venus: "venus-core-pool", fluid: "fluid-lending", curve: "curve-dex", jito: "jito-liquid-staking", marinade: "marinade-liquid-staking", steth: "lido", reth: "rocket-pool", rocketpool: "rocket-pool",
  uniswap: "uniswap-v3", raydium: "raydium-amm", orca: "orca-dex", meteora: "meteora-dlmm", aerodrome: "aero-slipstream", coinbase: "coinbase-wrapped-staked-eth", cbeth: "coinbase-wrapped-staked-eth",
};
const NOISE = /\b(?:finance|protocol|labs|dao|the|on|market|markets)\b/g;
export function projectNames(text) {
  const name = squash(text.toLowerCase().replace(/\bversion /, "v").replace(/\(.*\)/, "").replace(NOISE, " "));
  if (name.length < 2) return [];
  const names = [...new Set(all().map(({ project }) => project))];
  const wanted = Object.hasOwn(PROJECTS, name) ? PROJECTS[name] : name;
  const exact = names.filter((project) => squash(project) === squash(wanted) || squash(project.replace(/-(?:finance|protocol)$/, "")) === name);
  return exact.length > 0 ? exact : names.filter((project) => squash(project).startsWith(name));
}

// Coins and tokens by their full names.
const NAMED = {
  bitcoin: "BTC", ethereum: "ETH", ether: "ETH", solana: "SOL", avalanche: "AVAX", polygon: "POL", binancecoin: "BNB", bnbcoin: "BNB", tron: "TRX", aptos: "APT", cosmos: "ATOM", cosmoshub: "ATOM", nearprotocol: "NEAR", cardano: "ADA", chainlink: "LINK", hyperliquid: "HYPE", starknet: "STRK", polkadot: "DOT", celestia: "TIA", injective: "INJ",
  wrappedbitcoin: "WBTC", wrappedbtc: "WBTC", coinbasewrappedbtc: "CBBTC", coinbasebtc: "CBBTC", wrappedether: "WETH", wrappedethereum: "WETH", wrappedeth: "WETH", stakedether: "STETH", stakedethereum: "STETH", lidostakedether: "STETH", lidostakedeth: "STETH", wrappedstakedether: "WSTETH", wrappedsteth: "WSTETH", rocketpooleth: "RETH", wrappedeeth: "WEETH",
  tether: "USDT", tetherusd: "USDT", tetherusdt: "USDT", usdcoin: "USDC", circleusd: "USDC", dai: "DAI", daistablecoin: "DAI", skydollar: "USDS", ethenausde: "USDE", stakedusde: "SUSDE", ethenastakedusde: "SUSDE", paypalusd: "PYUSD", curveusd: "CRVUSD", savingsdai: "SDAI", savingsusds: "SUSDS", euro: "EURC", eurocoin: "EURC",
};
// The ticker for a coin's name. "Tether (USDT)" already holds its own.
export function ticker(text) {
  const inside = text.match(/^(?=.*\s).*\(\$?([A-Z][A-Za-z0-9.]{1,9})\)$/)?.[1];
  const name = squash(text.replace(/\b(?:token|native|staking|deposits?)\b/gi, ""));
  return inside ?? (Object.hasOwn(NAMED, name) ? NAMED[name] : text);
}

const SAME = { ETH: "WETH", BTC: "WBTC", BNB: "WBNB", AVAX: "WAVAX", MATIC: "WPOL", WMATIC: "WPOL", POL: "WPOL", WSOL: "SOL", USDT0: "USDT", "USD₮": "USDT", "USD₮0": "USDT" };
const token = (text) => { const name = text.toUpperCase().replace(/^\$/, "").replace(/ .*$/, ""); return Object.hasOwn(SAME, name) ? SAME[name] : name; };
export const tokensOf = (symbol) => symbol.split(/[-/+_\s]+/).filter(Boolean).map(token);
const sameTokens = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
// What a project pays its yield on, where people name the token put in.
const PAID = {
  "sky-lending": { USDS: "SUSDS", DAI: "SDAI", "": "SUSDS" }, "ethena-usde": { USDE: "SUSDE" }, lido: { WETH: "STETH", WSTETH: "STETH" }, "rocket-pool": { WETH: "RETH" }, "jito-liquid-staking": { SOL: "JITOSOL" }, "marinade-liquid-staking": { SOL: "MSOL" }, "ether.fi-stake": { WETH: "WEETH", EETH: "WEETH" }, "coinbase-wrapped-staked-eth": { WETH: "CBETH" },
};

// A staking project's own token carries the name of the coin it stakes, as SAVAX, ANKRETH and MATICX do.
const COINS = { WBTC: ["BTC"], WETH: ["ETH"], SOL: ["SOL"], WAVAX: ["AVAX"], WBNB: ["BNB"], WPOL: ["POL", "MATIC"], ATOM: ["ATOM"], APT: ["APT"], SUI: ["SUI"], NEAR: ["NEAR"], TRX: ["TRX"], STRK: ["STRK"], HYPE: ["HYPE"], FLOW: ["FLOW"] };
const stakes = (row, one) => !row.many && Object.hasOwn(COINS, one ?? "") && COINS[one].some((coin) => { const symbol = row.symbol.toUpperCase(); return symbol.endsWith(coin) || symbol === `${coin}X`; });

// The deepest listed pool for one asset or pair. Plain markets come before those with a note.
export function findYield({ project, symbol, chain }) {
  const place = chainName(chain);
  const names = projectNames(project);
  if (!place || names.length === 0) return null;
  const inPlace = all().filter((row) => row.chain === place && names.includes(row.project));
  const wanted = tokensOf(symbol);
  const [one] = wanted;
  const fits = (row) => (wanted.length > 1 ? sameTokens(tokensOf(row.symbol), wanted) : !row.many && (token(row.symbol) === one || token(row.symbol) === PAID[row.project]?.[one]));
  const paid = inPlace.find((row) => wanted.length === 1 && PAID[row.project]?.[one] === row.symbol);
  const exact = inPlace.filter(fits);
  // Vaults carry their manager's name before the asset's, as in STEAKUSDC.
  const vaults = wanted.length === 1 && one.length > 2 ? inPlace.filter((row) => /^(?:morpho|yearn|euler|concrete|lagoon|gauntlet|fluid|spark-savings)/.test(row.project) && token(row.symbol).endsWith(one)) : [];
  const staked = wanted.length === 1 ? inPlace.find((row) => stakes(row, one)) : null;
  return paid ?? exact.find(({ note }) => note === "") ?? exact[0] ?? vaults[0] ?? staked ?? null;
}

// The project's deepest pool for that asset on any chain, for when it has none where it was asked.
export function nearestYield({ project, symbol }) {
  const names = projectNames(project);
  const [one] = tokensOf(symbol);
  return all().find((row) => names.includes(row.project) && !row.many && (token(row.symbol) === one || stakes(row, one))) ?? null;
}

// The deepest listed trading pool for a pair, by its fee and exchange when they are given.
export function findPair({ tokens, fee, venue, version, chain }) {
  const place = chainName(chain);
  if (!place) return null;
  const fits = all().filter((row) => row.many && row.chain === place && sameTokens(tokensOf(row.symbol), tokens.map(token)) && (fee === null || Number(row.note.match(/([\d.]+)%/)?.[1]) === fee)
    && (!venue || squash(row.project).startsWith(venue) || (venue === "aerodrome" && row.project.startsWith("aero-"))) && (!version || !/-v\d/.test(row.project) || row.project.includes(`-v${version}`)));
  return fits.length > 0 ? { ...fits[0], others: fits.length - 1 } : null;
}

export const waits = { short: [1000, 3000], long: [5000, 10_000, 15_000] };

// The newest point of a pool's history, which DefiLlama refreshes every hour.
export async function latest(id, pauses = waits.short) {
  const { status, text } = await whenFree(() => fetchText(`https://${HOST}/chart/${id}`, { name: "DefiLlama", hosts: [HOST], maxBytes: 1_500_000, cf: edgeCache(600) }), pauses);
  if (status === 404) throw notFound("DefiLlama no longer lists that pool.");
  let point;
  try {
    point = JSON.parse(text.slice(text.lastIndexOf('{"timestamp"'), text.lastIndexOf("}]") + 1));
  } catch {
    throw unavailable("DefiLlama sent an unreadable answer. Try again shortly.");
  }
  if (!(Date.parse(point.timestamp) > Date.now() - MAX_AGE_MS)) throw unavailable("DefiLlama's figure for that pool is out of date, so I won't use it.");
  return point;
}

export const title = (project) => project.replace(/-(?:lend|lending|core-pool|liquid-staking|stake|dex|usde)$/, "").split("-").map((word) => (/^v\d$/.test(word) ? word : word[0].toUpperCase() + word.slice(1))).join(" ");
