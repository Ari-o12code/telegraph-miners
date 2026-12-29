import { badInput, notCovered, notFound, unavailable } from "../../lib/errors.js";
import { fetchJson, whenFree } from "../../lib/upstream.js";
import { findWallet } from "../chain/address.js";
import { CHAINS, parseChain } from "../chain/chains.js";
import { LATEST, inUnits, patience, race, readBlock, toBig } from "../chain/rpc.js";

// Free nodes that keep old state. Others only know the last few hours.
const ARCHIVES = {
  ethereum: ["gateway.tenderly.co/public/mainnet", "eth.drpc.org", "eth-mainnet.public.blastapi.io", "eth-pokt.nodies.app", "rpc.mevblocker.io"],
  polygon: ["gateway.tenderly.co/public/polygon", "polygon.drpc.org", "rpc-mainnet.matic.quiknode.pro"],
  arbitrum: ["arbitrum-one.public.blastapi.io", "arb-pokt.nodies.app", "arbitrum-one-public.nodies.app"],
};
// These keep old state too, but take one call at a time.
const SINGLE = { ethereum: "ethereum-mainnet.gateway.tatum.io", polygon: "polygon-mainnet.gateway.tatum.io", arbitrum: "arb-one-mainnet.gateway.tatum.io" };
// Arbitrum changed its software here, and no free node has the state from before.
const ARBITRUM_FROM = 22_207_817;
const ADDRESS = /(?<![0-9a-zA-Z])0x[0-9a-fA-F]{40}(?![0-9a-zA-Z])/;
const ENS = /(?<![\w.-])(?:[a-z0-9_-]+\.)+eth(?![\w-])/i;
const COUNT = /\b(?:nonce|tx[_ ]?count|transaction[_ ]count|(?:number|count) of (?:sent |outgoing )?(?:transactions|txs?|txns?)|how many (?:sent |outgoing )?(?:transactions|txs?|txns?))\b/i;
const TAGS = { latest: "latest", current: "latest", now: "latest", head: "latest", newest: "latest", finalized: "finalized", finalised: "finalized", safe: "safe", genesis: "0x0", earliest: "0x0" };

const nameOf = (chain) => Object.keys(CHAINS).find((name) => CHAINS[name] === chain);

export function readChain(chain, question) {
  if (chain) return parseChain(chain);
  const said = question?.match(/\b(ethereum|eth mainnet|polygon(?: pos)?|matic|arbitrum(?: one)?|base|optimism|op mainnet|bsc|bnb (?:smart )?chain|avalanche|gnosis|sepolia)\b(?! (?:address|wallet))/i)?.[1];
  return said ? parseChain(said) : CHAINS.ethereum;
}

const wholeNumber = (text) => { const digits = text.replace(/[,_ ]/g, ""); return /^\d{1,12}$/.test(digits) ? `0x${BigInt(digits).toString(16)}` : null; };
export function readHeight(block, question = "") {
  const text = (block ?? "").trim();
  if (/^0x[0-9a-f]{1,10}$/i.test(text)) return `0x${BigInt(text).toString(16)}`;
  const plain = wholeNumber(text.replace(/^#/, ""));
  if (plain) return plain;
  if (Object.hasOwn(TAGS, text.toLowerCase())) return TAGS[text.toLowerCase()];
  for (const each of [text, question]) {
    const bare = each.replace(new RegExp(ADDRESS, "g"), " ");
    const said = bare.match(/\b(?:block|height)(?: (?:number|height|no\.?))?\s*(?:is|of|at|=|:)?\s*#?\s*(\d{1,3}(?:[,_]\d{3})+|\d+|0x[0-9a-f]{1,10}\b)/i)?.[1] ?? bare.match(/#\s?(\d[\d,]*)/)?.[1];
    if (said) return /^0x/i.test(said) ? `0x${BigInt(said).toString(16)}` : wholeNumber(said);
    const word = bare.match(/\b(latest|current|finali[sz]ed|genesis)(?= (?:\w+ )?block\b)|\bright now\b|\bcurrently\b/i);
    if (word) return TAGS[(word[1] ?? "latest").toLowerCase()];
  }
  if (!text) return "latest";
  throw badInput("block must be a block number, for example 21000000.");
}

const SIZES = { wei: 0, kwei: 3, mwei: 6, gwei: 9 };
const TIMES = { k: 1000, thousand: 1000, m: 1e6, million: 1e6 };
const AMOUNT = "(\\d[\\d,]*(?:\\.\\d+)?|\\.\\d+)\\s*(k|thousand|m|million)?\\s*(eth(?:er)?|pol|matic|gwei|wei)\\b";
const WORDS = "(more than|greater than|higher than|over|above|exceed(?:s|ed)?|at least|less than|lower than|fewer than|under|below|at most)";
const isUp = (word) => !/less|lower|fewer|under|below|most/i.test(word);
const holds = (value, word, limit) => (isUp(word) ? value > limit : value < limit) || (/^at /i.test(word) && value === limit);

// A yes or no when the question states or limits the figure.
export function verdict(question, metric, { gwei, count }) {
  const text = (question ?? "").replace(new RegExp(ADDRESS, "g"), "the address");
  if (metric === "tx_count") {
    const limit = text.match(new RegExp(`${WORDS}\\s+(\\d[\\d,]*)\\s*(?:sent |outgoing )?(?:transactions|txs?|txns?)?`, "i"));
    if (limit) return holds(count, limit[1], Number(limit[2].replaceAll(",", ""))) ? "Yes. " : "No. ";
    const stated = text.match(/\b(?:nonce|count)\b[^.?]{0,30}?\b(?:is|was|of|equals?|equal to|=)\s*(\d[\d,]*)\b/i);
    return stated ? (count === Number(stated[1].replaceAll(",", "")) ? "Yes. " : "No. ") : "";
  }
  const found = text.match(new RegExp(`(?:${WORDS}\\s+)?(?:about |around |exactly |~|≈)?${AMOUNT}`, "i"));
  if (!found || (!found[1] && !/^\s*(?:is|was|did|does|do|has|had|were|are|verify|confirm|check|true)\b|\b(?:claim|states?|stated|says?|said|correct|right|true|match(?:es)?)\b/i.test(text))) return "";
  const size = SIZES[found[4].toLowerCase()] ?? 18;
  const limit = Number(found[2].replaceAll(",", "")) * (TIMES[found[3]?.toLowerCase()] ?? 1) * 10 ** (size - 9);
  if (found[1]) return holds(gwei, found[1], limit) ? "Yes. " : "No. ";
  // A stated figure is right when it rounds to what was read.
  const places = found[2].split(".")[1]?.length ?? 0;
  const step = 10 ** -places * (TIMES[found[3]?.toLowerCase()] ?? 1) * 10 ** (size - 9);
  return Math.abs(gwei - limit) <= Math.max(step * (/\b(?:about|around|roughly|approximately)\b|~|≈/i.test(text) ? 5 : 1), Math.abs(limit) * 1e-9) ? "Yes. " : "No. ";
}

const readings = (chain, height) => ([balance, nonce, block]) => {
  if (block === null) throw notFound(`${chain.name} has no block ${height.startsWith("0x") ? BigInt(height) : height} yet.`);
  return { wei: toBig(balance, chain.name), count: Number(toBig(nonce, chain.name)), block: readBlock(block, chain.name) };
};

async function oneByOne(chain, host, calls) {
  const answers = await Promise.all(calls.map(([method, params], id) => fetchJson(`https://${host}`, {
    name: chain.name, hosts: [host], method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }), timeoutMs: 8000,
  })));
  if (answers.some(({ data }) => !data || data.error || !("result" in data))) throw unavailable(`${chain.name} could not answer that. Try again shortly.`);
  return answers.map(({ data }) => data.result);
}

async function readState(chain, place, address, height) {
  const calls = [["eth_getBalance", [address, height]], ["eth_getTransactionCount", [address, height]], ["eth_getBlockByNumber", [height, false]]];
  const usable = readings(chain, height);
  const hosts = ARCHIVES[place] ?? chain.hosts;
  const single = SINGLE[place];
  const last = async (error) => {
    // Nodes often fail on a block that isn't there yet, which looks like being busy.
    if (error?.status === 503 && height.startsWith("0x")) {
      const latest = await race({ ...chain, hosts: chain.hosts }, [LATEST], ([block]) => readBlock(block, chain.name)).catch(() => null);
      if (latest && Number(height) > latest.number) throw notFound(`${chain.name} has no block ${Number(height)} yet. The latest is ${latest.number}.`);
    }
    if (!single || error?.status !== 503) throw error;
    return { ...usable(await oneByOne(chain, single, calls)), node: single };
  };
  const found = await race({ ...chain, hosts }, calls, usable, 2500).catch(last);
  if (found.wei > 0n || found.count > 0) return found;
  // A node without old state can answer zero, so ask another before saying it.
  const others = hosts.filter((host) => host !== found.node);
  const again = await race({ ...chain, hosts: others }, calls, usable, 2500).catch(() => null);
  return again && (again.wei > 0n || again.count > 0) ? again : found;
}

export async function accountAt({ address: rawAddress, block, chain: rawChain, metric: rawMetric, question }) {
  const chain = readChain(rawChain, question);
  const place = nameOf(chain);
  const wanted = rawAddress.match(ADDRESS)?.[0] ?? rawAddress.match(ENS)?.[0] ?? question?.match(ADDRESS)?.[0] ?? question?.match(ENS)?.[0] ?? rawAddress;
  const { address, name } = await findWallet(wanted);
  const height = readHeight(block, question);
  const metric = COUNT.test(rawMetric ?? "") || (!/balance/i.test(rawMetric ?? "") && COUNT.test(question ?? "")) ? "tx_count" : "balance";
  if (place === "arbitrum" && height.startsWith("0x") && Number(height) < ARBITRUM_FROM) throw notCovered(`I read Arbitrum One from block ${ARBITRUM_FROM.toLocaleString("en-US")} (August 2022) on.`);
  const { wei, count, block: at, node } = await whenFree(() => readState(chain, place, address, height), patience.pauses).catch((error) => {
    if (!ARCHIVES[place] && error?.status === 503) throw notCovered(`I read old blocks on Ethereum, Polygon and Arbitrum One. On ${chain.name} I only see recent ones.`);
    throw error;
  });
  const gwei = inUnits(wei, 9);
  const coins = inUnits(wei, 18);
  const who = name ? `${name} (${address})` : address;
  const when = `at ${chain.name} block ${at.number} (${at.time.slice(0, 16).replace("T", " ")} UTC)`;
  const lead = verdict(question, metric, { gwei: Number(gwei), count });
  if (!Number.isFinite(Number(gwei))) throw unavailable(`${chain.name} sent an unreadable number. Try again shortly.`);
  return {
    address, chain: place, block: String(at.number), balance_gwei: Number(gwei), balance_gwei_exact: gwei, balance_wei: wei.toString(), balance_coins: coins, coin: chain.coin, tx_count: count, metric, block_time: at.time, source: node.split("/")[0],
    answer: metric === "tx_count" ? `${lead}${who} had a transaction count (nonce) of ${count} ${when}. Its balance was ${coins} ${chain.coin}.` : `${lead}${who} held ${gwei} Gwei, which is ${coins} ${chain.coin}, ${when}. Its transaction count (nonce) was ${count}.`,
  };
}
