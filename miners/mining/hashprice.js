import { badInput, notFound, unavailable } from "../../lib/errors.js";
import { fetchJson, fetchText } from "../../lib/upstream.js";

const MEMPOOL = "mempool.space";
const BLOCKSTREAM = "blockstream.info";
const COINBASE = "api.exchange.coinbase.com";
const EXPLORER = "blockchain.info";
const HALVING = 210_000;
const FIRST_SUBSIDY = 5_000_000_000;
const HASHES_PER_DIFFICULTY = 2 ** 32;
const PH_PER_DAY = 1e15 * 86_400;
// How long to wait on mempool.space before asking blockstream.info as well.
const HEAD_START_MS = 1500;
const HASH = /^[0-9a-f]{64}$/;

export function parseHeight(text) {
  const digits = text.replace(/^(?:bitcoin )?(?:block )?(?:height )?#?/i, "").replace(/(?<=\d)[,_ ](?=\d{3})/g, "");
  const inside = /^\d{1,8}$/.test(digits) || /\/|\.\./.test(text) ? null : [...text.replace(/(?<=\d)[,_](?=\d{3})/g, "").matchAll(/(?<![\d.-])\d{1,8}(?![\d.]*\d)/g)].map(([number]) => number);
  const named = inside && (text.replace(/(?<=\d)[,_](?=\d{3})/g, "").match(/\b(?:block|height)\s*(?:height|number)?\s*#?(\d{1,8})\b/i)?.[1] ?? (inside.length === 1 ? inside[0] : null));
  if (named) return Number(named);
  if (!/^\d{1,8}$/.test(digits)) throw badInput("block_height must be a whole number, for example 840000.");
  return Number(digits);
}

// The newest block's height, for a question about the latest one.
export const isLatest = (text) => /^(?:the )?(?:latest|current|newest|tip|now|most recent)(?: (?:block|height|block height))?$/i.test(text.trim());
const tip = async (host) => parseHeight((await fetchText(`https://${host}/api/blocks/tip/height`, { name: host, hosts: [host], maxBytes: 100, timeoutMs: 5000 })).text.trim());
export const latestHeight = () => tip(MEMPOOL).catch(() => tip(BLOCKSTREAM));

export const subsidyAt = (height) => Math.floor(FIRST_SUBSIDY / 2 ** Math.floor(height / HALVING));

// What 1 PH/s earns in a day at a block's difficulty, when each block found pays what this one paid.
export const hashprice = (rewardSats, difficulty) => (rewardSats * PH_PER_DAY) / (difficulty * HASHES_PER_DIFFICULTY);

function checked({ id, height, difficulty, timestamp, reward }, wanted, source) {
  const subsidy = subsidyAt(wanted);
  const sound = height === wanted && HASH.test(id ?? "") && difficulty >= 1 && Number.isInteger(timestamp) && Number.isInteger(reward) && reward > 0;
  if (!sound) throw unavailable(`${source} sent an answer I can't trust, so I won't use it.`);
  return { difficulty, timestamp, reward, subsidy, source };
}

async function hashAt(host, name, height) {
  const { status, text } = await fetchText(`https://${host}/api/block-height/${height}`, { name, hosts: [host], maxBytes: 1000 });
  if (status === 404) return null;
  const hash = text.trim();
  if (!HASH.test(hash)) throw unavailable(`${name} sent an unreadable answer. Try again shortly.`);
  return hash;
}

async function fromMempool(height) {
  const hash = await hashAt(MEMPOOL, MEMPOOL, height);
  if (!hash) return null;
  const { data } = await fetchJson(`https://${MEMPOOL}/api/v1/block/${hash}`, { name: MEMPOOL, hosts: [MEMPOOL] });
  return checked({ ...data, reward: data?.extras?.reward }, height, MEMPOOL);
}

// The coinbase transaction pays out the block's whole reward.
async function fromBlockstream(height) {
  const hash = await hashAt(BLOCKSTREAM, BLOCKSTREAM, height);
  if (!hash) return null;
  const get = (path) => fetchJson(`https://${BLOCKSTREAM}/api/${path}`, { name: BLOCKSTREAM, hosts: [BLOCKSTREAM] });
  const [{ data: block }, { data: first }] = await Promise.all([get(`block/${hash}`), get(`block/${hash}/txs/0`)]);
  const coinbase = first?.[0];
  if (!coinbase?.vin?.[0]?.is_coinbase) throw unavailable(`${BLOCKSTREAM} sent an unreadable answer. Try again shortly.`);
  return checked({ ...block, reward: coinbase.vout.reduce((sum, out) => sum + out.value, 0) }, height, BLOCKSTREAM);
}

// Ask mempool.space, and blockstream.info as well when it fails or is slow.
function findBlock(height, headStart) {
  return new Promise((resolve, reject) => {
    let second;
    const askSecond = () => (second ??= fromBlockstream(height));
    const timer = setTimeout(() => askSecond().then(resolve, () => {}), headStart);
    fromMempool(height).then(resolve, () => askSecond().then(resolve, reject)).finally(() => clearTimeout(timer));
  });
}

const good = (price) => (Number.isFinite(price) && price > 0 ? price : null);
async function mempoolPrice(timestamp) {
  const { data } = await fetchJson(`https://${MEMPOOL}/api/v1/historical-price?currency=USD&timestamp=${timestamp}`, { name: MEMPOOL, hosts: [MEMPOOL], timeoutMs: 5000 });
  const row = data?.prices?.[0];
  return row && Math.abs(row.time - timestamp) < 2 * 86_400 ? good(row.USD) : null;
}

// Coinbase's trades in the hour the block was mined.
async function coinbasePrice(timestamp) {
  const hour = timestamp - (timestamp % 3600);
  const at = (seconds) => new Date(seconds * 1000).toISOString();
  const { data } = await fetchJson(`https://${COINBASE}/products/BTC-USD/candles?granularity=3600&start=${at(hour)}&end=${at(hour)}`, { name: "Coinbase", hosts: [COINBASE], timeoutMs: 5000 });
  const row = Array.isArray(data) ? data.find(([time]) => time === hour) : null;
  return row ? good(row[4]) : null;
}

// The dollar price of bitcoin when a block was mined, or null when no source has one.
const dollarsAt = async (timestamp) => (await coinbasePrice(timestamp).catch(() => null)) ?? (await mempoolPrice(timestamp).catch(() => null));

// The last block mined by the end of a day.
export async function heightOn(day) {
  const end = Date.parse(`${day}T23:59:59Z`) / 1000;
  try {
    const { data } = await fetchJson(`https://${MEMPOOL}/api/v1/mining/blocks/timestamp/${end}`, { name: MEMPOOL, hosts: [MEMPOOL], timeoutMs: 5000 });
    if (Number.isInteger(data?.height)) return data.height;
  } catch { /* ask the other source */ }
  const { data } = await fetchJson(`https://${EXPLORER}/blocks/${end * 1000}?format=json`, { name: EXPLORER, hosts: [EXPLORER], maxBytes: 200_000 });
  const heights = (Array.isArray(data) ? data : data?.blocks ?? []).filter((block) => Number.isInteger(block?.height) && block.time <= end).map(({ height }) => height);
  if (heights.length === 0) throw unavailable("Neither source could name that day's blocks. Try again shortly.");
  return Math.max(...heights);
}

export async function hashpriceAt(height, headStart = HEAD_START_MS) {
  const block = await findBlock(height, headStart);
  if (!block) throw notFound(`Bitcoin has no block ${height} yet.`);
  const { difficulty, timestamp, reward, subsidy, source } = block;
  const price = Number(hashprice(reward, difficulty).toFixed(6));
  const usd = await dollarsAt(timestamp);
  return {
    hashprice_sats_per_ph_day: price,
    hashprice_usd_per_ph_day: usd ? Number(((price * usd) / 1e8).toFixed(4)) : null,
    hashprice_without_fees_sats_per_ph_day: Number(hashprice(subsidy, difficulty).toFixed(6)),
    unit: "sats per PH/s per day",
    block_height: height,
    hashrate_eh_s: Number(((difficulty * HASHES_PER_DIFFICULTY) / 600 / 1e18).toFixed(6)),
    block_time: new Date(timestamp * 1000).toISOString(),
    difficulty,
    reward_sats: reward,
    subsidy_sats: subsidy,
    fees_sats: Math.max(0, reward - subsidy),
    btc_usd: usd,
    source,
  };
}
