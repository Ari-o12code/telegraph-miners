import { badInput, notFound, unavailable } from "../../lib/errors.js";
import { fetchJson, fetchText } from "../../lib/upstream.js";

const MEMPOOL = "mempool.space";
const BLOCKSTREAM = "blockstream.info";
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
export async function latestHeight() {
  const { text } = await fetchText(`https://${MEMPOOL}/api/blocks/tip/height`, { name: MEMPOOL, hosts: [MEMPOOL], maxBytes: 100 });
  return parseHeight(text.trim());
}

export const subsidyAt = (height) => Math.floor(FIRST_SUBSIDY / 2 ** Math.floor(height / HALVING));

// What 1 PH/s earns in a day at a block's difficulty, when each block found pays what this one paid.
export const hashprice = (rewardSats, difficulty) => (rewardSats * PH_PER_DAY) / (difficulty * HASHES_PER_DIFFICULTY);

function checked({ id, height, difficulty, timestamp, reward }, wanted, source) {
  const subsidy = subsidyAt(wanted);
  const sound = height === wanted && HASH.test(id ?? "") && difficulty >= 1 && Number.isInteger(timestamp) && Number.isInteger(reward) && reward > 0;
  if (!sound) throw unavailable(`${source} sent an answer I can't trust, so I won't use it.`);
  return { hash: id, difficulty, timestamp, reward, subsidy, source };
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

export async function hashpriceAt(height, headStart = HEAD_START_MS) {
  const block = await findBlock(height, headStart);
  if (!block) throw notFound(`Bitcoin has no block ${height} yet.`);
  const { hash, difficulty, timestamp, reward, subsidy, source } = block;
  const price = Number(hashprice(reward, difficulty).toFixed(6));
  const hashrate = Number(((difficulty * HASHES_PER_DIFFICULTY) / 600 / 1e18).toFixed(6));
  return {
    hashprice_sats_per_ph_day: price,
    unit: "sats per PH/s per day",
    hashprice_subsidy_only: Number(hashprice(subsidy, difficulty).toFixed(6)),
    block_height: height,
    block_hash: hash,
    block_time: new Date(timestamp * 1000).toISOString(),
    difficulty,
    hashrate_eh_s: hashrate,
    reward_sats: reward,
    subsidy_sats: subsidy,
    fees_sats: Math.max(0, reward - subsidy),
    source,
    answer: `${price.toFixed(2)} sats per PH/s per day. At Bitcoin block ${height}, difficulty was ${difficulty} and the block paid ${reward} sats, of which ${Math.max(0, reward - subsidy)} were fees. That implies about ${hashrate.toPrecision(4)} EH/s across the network.`,
  };
}
