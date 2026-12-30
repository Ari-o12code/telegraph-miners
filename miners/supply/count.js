import { badInput, notCovered, notFound, unavailable } from "../../lib/errors.js";
import { asksWhy } from "../../lib/explain.js";
import { ETHER, whySupply } from "./why.js";
import { fetchJson, whenFree } from "../../lib/upstream.js";
import { CHAINS, parseChain } from "../chain/chains.js";
import { readSymbol } from "../chain/reads.js";
import { LATEST, inUnits, patience, race, read, readBlock, toBig } from "../chain/rpc.js";
import { TOKENS } from "./tokens.js";

const SOLANA = ["solana-rpc.publicnode.com", "api.mainnet-beta.solana.com"];
const EXPLORERS = ["mempool.space", "blockstream.info"];
const MINTS = {
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", JUP: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  WIF: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", PYTH: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", RAY: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", PYUSD: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
};
const ELSEWHERE = /\bon (?:the )?(tron|near|aptos|sui|ton|cardano|stellar|algorand|cosmos|hedera|fantom|sonic|linea|scroll|zksync|blast|mantle|celo|starknet|berachain|unichain|xrp ledger|polkadot|kusama|tezos)\b/i;

const BY_SYMBOL = new Map();
const BY_NAME = new Map();
const plain = (text) => text.toLowerCase().replace(/['’]s\b/g, "").replace(/[^a-z0-9.+-]+/g, " ").replace(/\.(?= |$)/g, "").trim();
for (const row of TOKENS.trim().split("\n")) {
  const [symbol, chain, address, name] = row.split("|");
  const token = { symbol, chain, address, name };
  for (const [map, key] of [[BY_SYMBOL, symbol.toUpperCase()], [BY_NAME, plain(name).replace(/ (?:token|coin|protocol)$/, "")]]) {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(token);
  }
}
// Everyday names that differ from the ones on the list.
const ALSO = { tether: "USDT", "tether usd": "USDT", "usd coin": "USDC", "circle usdc": "USDC", "shiba inu": "SHIB", shiba: "SHIB", "lido dao": "LDO", "lido staked ether": "STETH", "staked ether": "STETH", "wrapped bitcoin": "WBTC", "wrapped btc": "WBTC", "wrapped ether": "WETH", "wrapped ethereum": "WETH", "dai stablecoin": "DAI", "paypal usd": "PYUSD", "ethereum name service": "ENS", chainlink: "LINK", uniswap: "UNI", pepe: "PEPE", worldcoin: "WLD", maker: "MKR", "rocket pool eth": "RETH", "arbitrum token": "ARB", "optimism token": "OP", pancakeswap: "CAKE", "euro coin": "EURC" };
// Words of a question that are also token symbols.
const PLAIN_WORDS = new Set("THE TOTAL SUPPLY TOKEN TOKENS COIN COINS IS IT IN OF ON AT FOR AND OR AN A WHAT HOW MANY MUCH NOW CURRENT CURRENTLY CHAIN MAINNET NETWORK CONTRACT ADDRESS VERIFY CHECK EXIST EXISTS CIRCULATING MAX THERE ARE ITS RIGHT TODAY LATEST PLEASE TELL ME GIVE GET READ REPORT WHOLE UNITS ERC20 ERC-20 ERC BEP20 BEP-20 SPL ETHEREUM ETH BASE ARBITRUM OPTIMISM POLYGON BSC BNB AVALANCHE GNOSIS SOLANA SMART ID USD WITH FROM THAT THIS ONE ALL HAS HAVE BEEN MINTED ISSUED OUTSTANDING ACROSS NATIVE USE USING BLOCK DATA LIVE STATE STABLECOIN VALUE NUMBER TIME AS BY DO DOES TO MOST REAL ANY OUT SO FAR WRAPPED STAKED".split(" "));

const solanaMint = (text) => text.match(/(?<![A-Za-z0-9])[1-9A-HJ-NP-Za-km-z]{32,44}(?![A-Za-z0-9])/)?.[0];

// The chain a question names, or null. A token's own name is not a chain unless "on" comes first.
function namedChain(text) {
  const elsewhere = text.match(ELSEWHERE);
  if (elsewhere) throw notCovered(`I can't read tokens on ${elsewhere[1]}.`);
  const chains = "ethereum(?: sepolia| mainnet)?|eth mainnet|mainnet|sepolia|base|arbitrum(?: one)?|optimism|op mainnet|polygon(?: pos)?|bsc|bnb(?: smart)? chain|binance smart chain|avalanche(?: c-chain)?|gnosis(?: chain)?|solana";
  const said = text.match(new RegExp(`\\b(?:on|chain:?|network:?) (?:the )?(${chains}|eth|arb|op|matic|avax|bnb|sol)\\b`, "i")) ?? text.match(new RegExp(`(?:[,(/@:-]\\s*|\\b)(${chains})\\b(?! (?:token|name service))`, "i"));
  if (said) return /^sol/i.test(said[1]) ? "solana" : parseChain(said[1]);
  const id = text.match(/\b(?:chain ?id|eip155)[: ]*(\d+)\b/i);
  return id ? parseChain(id[1]) : null;
}

// Tokens whose own chain isn't Ethereum, though a copy of them is there.
const HOME = { ARB: "arbitrum", CAKE: "bsc", GMX: "arbitrum", JOE: "avalanche", VELO: "optimism", OP: "optimism", AERO: "base" };

export function parseToken(text) {
  const asked = text.trim();
  if (!asked) throw badInput("token must be a token symbol or contract address.");
  const contract = asked.match(/0x[0-9a-fA-F]+/)?.[0];
  if (contract) {
    if (contract.length !== 42) throw badInput("A contract address is 0x followed by 40 hex digits.");
    const address = contract.toLowerCase();
    const known = TOKENS.match(new RegExp(`\\|([a-z]+)\\|${address}\\|`))?.[1];
    const chain = namedChain(asked.replace(contract, " "));
    return { chain: chain && chain !== "solana" ? chain : known ? CHAINS[known] : null, address, symbol: null };
  }
  const mint = solanaMint(asked);
  if (mint) return { chain: "solana", address: mint, symbol: null };

  if (/^(?:bitcoin|btc)$/i.test(asked)) return { chain: "bitcoin", symbol: "BTC" };
  const chain = namedChain(asked);
  const pick = (tokens) => {
    if (!chain) return tokens.find((token) => HOME[token.symbol] === token.chain) ?? tokens.find((token) => token.chain === "ethereum") ?? tokens[0];
    return tokens.find((token) => CHAINS[token.chain] === chain) ?? null;
  };
  const words = asked.replace(/['’]s\b/g, "").split(/[^A-Za-z0-9.+₮-]+/).map((word) => word.replace(/[.-]+$/, "")).filter(Boolean);
  const loose = ` ${plain(asked)} `;
  const inside = (key) => loose.includes(` ${key} `);
  const usable = (word) => !PLAIN_WORDS.has(word.toUpperCase());
  const marked = asked.match(/[$(]\s*([A-Za-z0-9.]{2,12})\b/)?.[1];
  const known = (symbol) => symbol !== "SOL" && BY_SYMBOL.has(symbol) || (chain === "solana" && Object.hasOwn(MINTS, symbol));
  const symbol = [
    words.length === 1 ? words[0].toUpperCase() : null,
    marked && usable(marked) ? marked.toUpperCase() : null,
    ...words.filter((word) => usable(word) && /[A-Z]/.test(word.slice(1))).map((word) => word.toUpperCase()),
    Object.keys(ALSO).sort((a, b) => b.length - a.length).filter(inside).map((key) => ALSO[key])[0],
  ].find((word) => word && known(word));

  if (/\b(?:bitcoin|btc)\b/i.test(asked) && !symbol) return { chain: "bitcoin", symbol: "BTC" };
  if (!symbol && /\b(?:solana|sol)\b/i.test(asked) && !words.some((word) => usable(word) && !/^sol$/i.test(word) && known(word.toUpperCase()))) return { chain: "solana", symbol: "SOL" };
  const byName = symbol ? null : [...BY_NAME.keys()].filter((key) => key.length > 2 && inside(key) && usable(key) && (words.length < 4 || key.includes(" ") || words.some((word) => /^[A-Z]/.test(word) && plain(word) === key))).sort((a, b) => b.length - a.length)[0];
  const lower = symbol ? null : words.filter((word) => usable(word) && word.length > 1).map((word) => word.toUpperCase()).find(known);
  const wanted = symbol ?? lower;
  if (chain === "solana" && wanted && Object.hasOwn(MINTS, wanted)) return { chain, address: MINTS[wanted], symbol: wanted };
  const lists = [BY_SYMBOL.get(symbol), BY_NAME.get(byName), BY_SYMBOL.get(lower)].filter(Boolean);
  if (lists.length === 0) {
    if (/\b(?:ethereum|ether|eth)\b/i.test(asked)) throw notCovered("ETH has no contract that reports its supply, so I can't read it. I read tokens, BTC and SOL.");
    throw notCovered(`I don't know the contract for ${asked.slice(0, 40)}. Send its address and chain.`);
  }
  const token = chain === "solana" ? null : lists.map(pick).find(Boolean);
  if (!token) throw notCovered(`I don't know the ${lists[0][0].symbol} contract on ${chain === "solana" ? "Solana" : chain.name}. Send its address.`);
  return { chain: CHAINS[token.chain], address: token.address, symbol: token.symbol };
}

const written = (exact) => Number(exact).toLocaleString("en-US", { maximumFractionDigits: Number(exact) >= 1000 ? 2 : 6 });
const minute = (iso) => iso.slice(0, 16).replace("T", " ");

const DEAD = "0x000000000000000000000000000000000000dead";
// Shiba Inu's own burn address.
const BURN = "0xdead000000000000000042069420694206942069";
const ZERO = `0x${"0".repeat(40)}`;
// The addresses whose holding a question asks about: any it names, or the two that tokens are burned to.
export function heldAt(text, contract) {
  const named = [...new Set((text.match(/(?<![0-9a-z])0x[0-9a-f]{40}(?![0-9a-z])/gi) ?? []).map((one) => one.toLowerCase()))].filter((one) => one !== contract);
  if (/0x0+(?:\.{2,}|…)?0*dead\b/i.test(text)) named.push(DEAD);
  if (/\b(?:burn(?:s|t|ed|ing)?|dead|null|zero|destroyed)\b/i.test(text) && !named.length) named.push(DEAD, ZERO, BURN);
  return [...new Set(named)].slice(0, 3);
}
const nameOf = (holder) => (holder === DEAD ? "the burn address 0x...dEaD" : holder === ZERO ? "the zero address" : holder === BURN ? "the burn address 0xdead...2069" : holder);

async function fromContract({ chain, address, symbol, text = "" }, ask = read) {
  const holders = heldAt(text, address);
  const call = (data) => ["eth_call", [{ to: address, data }, "latest"]];
  const found = await ask(chain, [call("0x18160ddd"), call("0x313ce567"), call("0x95d89b41"), LATEST, ...holders.map((one) => call(`0x70a08231${one.slice(2).padStart(64, "0")}`))], ([supply, places, name, block, ...held]) => {
    if (supply === "0x" || places === "0x") throw notFound(`${address} is not a token contract on ${chain.name}.`);
    const decimals = toBig(places, chain.name);
    if (decimals > 36n) throw notFound(`${address} is not a token contract on ${chain.name}.`);
    return { exact: inUnits(toBig(supply, chain.name), Number(decimals)), decimals: Number(decimals), name: readSymbol(name), block: readBlock(block, chain.name), units: toBig(supply, chain.name), held: held.map((amount) => toBig(amount, chain.name)) };
  });
  const label = found.name ?? symbol ?? "tokens";
  const kept = found.held.reduce((sum, amount) => sum + amount, 0n);
  const share = found.units ? Number((kept * 1_000_000n) / found.units) / 10_000 : 0;
  const filled = holders.map((one, i) => [one, found.held[i]]).filter(([, amount], i) => amount > 0n || (kept === 0n && i === 0));
  const parts = filled.map(([one, amount]) => `${nameOf(one)} holds ${written(inUnits(amount, found.decimals))} ${label}`).join(", and ");
  const lead = holders.length ? `At block ${found.block.number}, ${parts}${kept ? `, ${share}% of the supply. The contract's totalSupply still counts them, because sending tokens to an address doesn't lower it. Without them, ${written(inUnits(found.units - kept, found.decimals))} ${label} are left` : ""}. ` : "";
  return {

    token: label, chain: chain.name, total_supply: Number(found.exact), total_supply_exact: found.exact, decimals: found.decimals, contract: address, block_number: found.block.number, as_of: found.block.time, source: found.node,
    answer: `${lead}The total supply of ${label} on ${chain.name} is ${written(found.exact)} ${label}, read from contract ${address} at block ${found.block.number}, ${minute(found.block.time)} UTC. This counts ${chain.name} only.`,
  };
}

// An address with no chain named: the first chain where it is a token.
async function anywhere(token) {
  const chains = Object.values(CHAINS).filter(({ id }) => id !== 11155111);
  const tried = await Promise.allSettled(chains.map((chain) => fromContract({ ...token, chain }, race)));
  const found = tried.find(({ status, value }) => status === "fulfilled" && value.total_supply > 0) ?? tried.find(({ status }) => status === "fulfilled");
  if (found) return found.value;
  if (tried.some(({ reason }) => reason.status === 503)) throw unavailable("Some chains did not answer. Name the chain, or try again shortly.");
  throw notFound(`${token.address} is not a token contract on ${chains.map(({ name }) => name).join(", ")}.`);
}

// Ask one Solana node, then the other. Only the second gives the supply of SOL.
async function solana(method, params, hosts = SOLANA) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  const once = async () => {
    for (const host of hosts) {
      const { data } = await fetchJson(`https://${host}/`, { name: "Solana", hosts: [host], method: "POST", headers: { "content-type": "application/json" }, body, timeoutMs: 6000 }).catch(() => ({}));
      if (data?.error?.code === -32602) throw notFound("That is not a token on Solana.");
      if (data?.result) return { ...data.result, host };
    }
    throw unavailable("Solana could not answer that. Try again shortly.");
  };
  return whenFree(once, patience.pauses);
}

async function onSolana({ address, symbol }) {
  const as_of = new Date().toISOString();
  const { context, value, host } = address ? await solana("getAccountInfo", [address, { encoding: "jsonParsed" }]) : await solana("getSupply", [{ excludeNonCirculatingAccountsList: true }], SOLANA.slice(1));
  const mint = value?.data?.parsed;
  if (address && mint?.type !== "mint") throw notFound(`${address} is not a token on Solana.`);
  const units = address ? mint.info?.supply : value?.total;
  const decimals = address ? mint.info?.decimals : 9;
  if (!/^\d+$/.test(String(units)) || !Number.isInteger(decimals)) throw unavailable("Solana sent an unreadable answer. Try again shortly.");
  const exact = inUnits(BigInt(units), decimals);
  const label = symbol ?? "tokens";
  return {
    token: symbol ?? address, chain: "Solana", total_supply: Number(exact), total_supply_exact: exact, decimals, contract: address ?? null, block_number: context?.slot ?? null, as_of, source: host,
    answer: `The total supply of ${symbol ?? address} on Solana is ${written(exact)} ${label}, read at slot ${context?.slot}, ${minute(as_of)} UTC.${address ? " This counts Solana only." : ""}`,
  };
}

// Every block pays a set reward that halves each 210,000 blocks, so the height gives the supply.
export function minedAt(height) {
  let supply = 0n;
  let left = BigInt(height) + 1n;
  for (let reward = 5_000_000_000n; left > 0n && reward > 0n; reward /= 2n) {
    const blocks = left < 210_000n ? left : 210_000n;
    supply += blocks * reward;
    left -= blocks;
  }
  return supply;
}

async function ofBitcoin() {
  for (const host of EXPLORERS) {
    try {
      const { data: height } = await fetchJson(`https://${host}/api/blocks/tip/height`, { name: host, hosts: [host], timeoutMs: 6000 });
      if (!Number.isInteger(height) || height < 900_000) continue;
      const exact = inUnits(minedAt(height), 8);
      const as_of = new Date().toISOString();
      return {
        token: "BTC", chain: "Bitcoin", total_supply: Number(exact), total_supply_exact: exact, decimals: 8, contract: null, block_number: height, as_of, source: host,
        answer: `The total supply of BTC is ${written(exact)} BTC, from the block rewards up to block ${height}, ${minute(as_of)} UTC. The cap is 21,000,000 BTC.`,
      };
    } catch { /* ask the next explorer */ }
  }
  throw unavailable("No Bitcoin explorer answered. Try again shortly.");
}

export async function totalSupply({ token: asked, question = "" }) {
  // The chain can stand in the question alone.
  const chain = namedChain(asked.replace(/0x[0-9a-f]+/gi, " ")) ? null : namedChain(question.replace(/0x[0-9a-f]+/gi, " "));
  if (/^(?:eth|ether|ethereum)$/i.test(asked.trim()) && asksWhy(question)) return { token: "ETH", chain: "Ethereum", total_supply: null, answer: ETHER };
  let token = parseToken(asked);
  if (chain && token.chain !== chain && token.chain !== "bitcoin") {
    try { token = parseToken(`${asked} on ${chain.name ?? chain}`); } catch (error) { if (token.symbol) throw error; }
  }
  token = { ...token, text: `${asked} ${question}` };
  if (token.chain === "bitcoin") return ofBitcoin();
  if (token.chain === "solana") return onSolana(token);
  const found = await (token.chain ? fromContract(token) : anywhere(token));
  const reason = asksWhy(question) ? whySupply(found.token, question) : null;
  return reason ? { ...found, answer: `${reason} ${found.answer}` } : found;
}
