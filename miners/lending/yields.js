import { PublicError, notCovered, notFound, unavailable } from "../../lib/errors.js";
import { CHAINS, parseChain } from "../chain/chains.js";
import { readSymbol, sameSymbol } from "../chain/reads.js";
import { LATEST, read, readBlock } from "../chain/rpc.js";
import { findOther, otherYield } from "./others.js";
import { findYield, latest, nearestYield, ticker, title, waits } from "../../lib/llama.js";
import { AAVE, COMPOUND, COMPOUND_BASE, MORE, SAVINGS } from "./markets.js";

const YEAR = 31_536_000;
const RAY = 1e27;
const PROJECTS = {
  "aave-v3": "aave-v3", aave: "aave-v3", "aave v3": "aave-v3", aavev3: "aave-v3", spark: "spark", sparklend: "spark", "spark lend": "spark", "spark protocol": "spark",
  "compound-v3": "compound-v3", compound: "compound-v3", "compound v3": "compound-v3", "compound iii": "compound-v3", comet: "compound-v3",
  sky: "sky", "sky-lending": "sky", "sky savings": "sky", "sky savings rate": "sky", susds: "sky", makerdao: "makerdao", maker: "makerdao", "dai savings rate": "makerdao", dsr: "makerdao", sdai: "makerdao",
};
const TITLES = { "aave-v3": "Aave v3", spark: "SparkLend", "compound-v3": "Compound v3", "sky-lending": "Sky", sky: "the Sky savings rate", makerdao: "the Dai savings rate" };

export function parseProject(text) {
  const plain = text.toLowerCase().replace(/\s+/g, " ").replace(/ (?:finance|protocol)$/, "").trim();
  const loose = plain.replace(/[-_]+/g, " ").replace(/\bversion |\bv(?=\d)/g, "v").replace(/\(.*\)/, "").trim();
  const name = Object.hasOwn(PROJECTS, plain) ? plain : loose;
  if (!Object.hasOwn(PROJECTS, name)) throw notCovered(`I know no ${text.slice(0, 40)} pool of $400,000 or more for that asset and chain. Name the project, its asset and the chain, for example aave-v3, USDC and Ethereum.`);
  return PROJECTS[name];
}

const words = (result, count, name) => {
  if (typeof result !== "string" || !/^0x[0-9a-f]*$/i.test(result) || result.length < 2 + count * 64) throw unavailable(`${name} sent an unreadable answer. Try again shortly.`);
  return Array.from({ length: count }, (_, i) => BigInt(`0x${result.slice(2 + i * 64, 66 + i * 64)}`));
};
const call = (to, data) => ["eth_call", [{ to, data }, "latest"]];
const pad = (value) => value.toString(16).padStart(64, "0");
// The yearly yield when the per-second rate is added to the balance as it accrues.
export const yearly = (perSecond) => Math.expm1(YEAR * Math.log1p(perSecond));

function checkAsset(result, wanted, chain) {
  if (!sameSymbol(readSymbol(result), wanted.replace(/\.E$/, ""))) throw unavailable(`The ${wanted} contract I know on ${chain.name} no longer answers to that name, so I won't use it.`);
}

async function aave(project, key, chain, asset) {
  const pool = AAVE[project][key];
  if (!pool) throw notCovered(`I don't read ${TITLES[project]} on ${chain.name}. I read it on ${Object.keys(AAVE[project]).map((name) => CHAINS[name].name).join(", ")}.`);
  const token = { ...chain.tokens, ...MORE[key] }[asset];
  if (!token) throw notCovered(`I don't know the ${asset} contract on ${chain.name}.`);
  return read(chain, [call(pool, `0x35ea6a75${pad(BigInt(token))}`), call(token, "0x95d89b41"), LATEST], ([data, symbol, latest]) => {
    checkAsset(symbol, asset, chain);
    const reserve = words(data, 9, chain.name);
    if (reserve[8] === 0n) throw notFound(`${TITLES[project]} has no ${asset} market on ${chain.name}.`);
    return { perSecond: Number(reserve[2]) / RAY / YEAR, block: readBlock(latest, chain.name), contract: pool };
  });
}

async function compound(key, chain, asset) {
  const market = COMPOUND[key]?.[asset];
  if (!market) throw notCovered(`I don't read a Compound v3 ${asset} market on ${chain.name}.`);
  const token = COMPOUND_BASE[key]?.[asset] ?? chain.tokens[asset];
  const { used } = await read(chain, [call(market, "0x7eb71131"), call(token, "0x95d89b41"), call(market, "0xc55dae63")], ([utilization, symbol, base]) => {
    checkAsset(symbol, asset, chain);
    if (words(base, 1, chain.name)[0] !== BigInt(token)) throw unavailable(`The Compound market I know on ${chain.name} is not for ${asset}, so I won't use it.`);
    return { used: words(utilization, 1, chain.name)[0] };
  });
  return read(chain, [call(market, `0xd955759d${pad(used)}`), LATEST], ([rate, latest]) => ({ perSecond: Number(words(rate, 1, chain.name)[0]) / 1e18, block: readBlock(latest, chain.name), contract: market }));
}

async function savings(project, key, chain, asset) {
  const found = SAVINGS[project][asset];
  if (key !== "ethereum" || !found) throw notCovered(`I read ${TITLES[project]} for ${Object.keys(SAVINGS[project])[0]} on Ethereum only.`);
  return read(chain, [call(found.to, found.call), LATEST], ([rate, latest]) => ({ perSecond: Number(words(rate, 1, chain.name)[0] - 10n ** 27n) / RAY, block: readBlock(latest, chain.name), contract: found.to }));
}

const percent = (value) => `${Number(value.toFixed(2))}%`;
// DefiLlama's hourly figure. Reward tokens are kept apart from the plain yield.
async function listedYield(listed, asked, pauses) {
  const { apy, apyBase, apyReward, timestamp } = await latest(listed.id, pauses);
  const plain = typeof apyBase === "number" ? apyBase : apy;
  if (typeof plain !== "number" || plain < 0 || plain > 1000) throw unavailable("DefiLlama has no usable rate for that right now. Try again shortly.");
  const reward = typeof apyBase === "number" && apyReward > 0 ? apyReward : 0;
  const bps = Number((plain * 100).toFixed(2));
  const name = TITLES[listed.project] ?? title(listed.project);
  const as_of = new Date(timestamp).toISOString();
  return {
    project: listed.project, symbol: listed.symbol, chain: listed.chain, supply_apy: bps, unit: "basis points", supply_apy_pct: Number(plain.toFixed(4)), reward_apy_pct: Number(reward.toFixed(4)), as_of, source: "DefiLlama",
    answer: `The supply APY for ${asked.symbol} on ${name} (${listed.chain}) is ${percent(plain)}, or ${bps} basis points, as of ${as_of.slice(0, 16).replace("T", " ")} UTC, from DefiLlama.${reward ? ` Reward tokens add ${percent(reward)}.` : ""}${listed.note || !listed.symbol.toUpperCase().includes(asked.symbol.toUpperCase()) || (listed.project === "morpho-blue" && listed.symbol !== asked.symbol.toUpperCase()) ? ` This is its ${listed.symbol}${listed.note ? ` (${listed.note})` : ""} pool, the largest that fits.` : ""}`,
  };
}

// DefiLlama lists most projects. For the few I can read myself, their contracts are the second source.
// When neither answers, wait longer for DefiLlama.
export async function supplyYield(asked) {
  const params = { ...asked, symbol: ticker(asked.symbol.trim()) };
  const listed = findYield(params);
  if (!listed) {
    return contractYield(params).catch(async (error) => {
      const near = error.status === 422 ? nearestYield(params) : null;
      if (!near) throw error;
      const found = await listedYield(near, { symbol: near.symbol }).catch(() => { throw error; });
      return { ...found, answer: `I find no ${params.symbol} yield for ${TITLES[near.project] ?? title(near.project)} on ${asked.chain.trim()}. The closest is on ${near.chain}. ${found.answer}` };
    });
  }
  try {
    return await listedYield(listed, params);
  } catch (error) {
    if (!(error instanceof PublicError)) throw error;
    return contractYield(params).catch((later) => {
      if (/limiting calls|did not answer/.test(error.message)) return listedYield(listed, params, waits.long);
      throw later.status === 422 ? error : later;
    });
  }
}

async function contractYield({ project: rawProject, symbol, chain: rawChain }) {
  const other = findOther(rawProject);
  if (other) return otherYield(other, { symbol, chain: rawChain });
  const project = parseProject(rawProject);
  const chain = parseChain(rawChain);
  const key = Object.keys(CHAINS).find((name) => CHAINS[name] === chain);
  const plain = symbol.toUpperCase().replace(/^\$/, "");
  const asset = { ETH: "WETH", BTC: "WBTC", SUSDS: "USDS", SDAI: "DAI" }[plain] ?? plain;
  if (!/^[A-Z0-9.]{2,12}$/.test(asset)) throw notCovered("Send one asset by its symbol, for example USDC.");
  const { perSecond, block, contract, node } = project === "compound-v3" ? await compound(key, chain, asset) : Object.hasOwn(AAVE, project) ? await aave(project, key, chain, asset) : await savings(project, key, chain, asset);
  const apy = yearly(perSecond);
  if (!Number.isFinite(apy) || apy < 0 || apy > 5) throw unavailable("The contract's rate looks wrong, so I won't report it.");
  const bps = Number((apy * 10_000).toFixed(2));
  return {
    project, symbol: asset, chain: chain.name, supply_apy: bps, unit: "basis points", supply_apy_pct: Number((apy * 100).toFixed(4)), supply_apr_pct: Number((perSecond * YEAR * 100).toFixed(4)),
    contract, block_number: block.number, as_of: block.time, source: node,
    answer: `The supply APY for ${asset} on ${TITLES[project]} (${chain.name}) is ${percent(apy * 100)}, or ${bps} basis points, read from its contract at block ${block.number}, ${block.time.slice(0, 16).replace("T", " ")} UTC. Reward tokens are left out.`,
  };
}
