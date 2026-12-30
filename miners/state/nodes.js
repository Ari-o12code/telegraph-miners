import { unavailable } from "../../lib/errors.js";
import { CHAINS } from "../chain/chains.js";
import { race, read } from "../chain/rpc.js";

// Free nodes that keep old state, by chain. The rest only know recent blocks.
const OLD = {
  ethereum: ["gateway.tenderly.co/public/mainnet", "eth.drpc.org", "eth-mainnet.public.blastapi.io", "eth-pokt.nodies.app", "rpc.mevblocker.io"],
  base: ["base.gateway.tenderly.co", "base.drpc.org", "mainnet.base.org", "base-mainnet.public.blastapi.io", "base-public.nodies.app"],
  optimism: ["optimism.gateway.tenderly.co", "optimism.drpc.org", "mainnet.optimism.io", "optimism-public.nodies.app"],
  arbitrum: ["arbitrum-one.public.blastapi.io", "arb-pokt.nodies.app", "arbitrum-one-public.nodies.app", "arbitrum.drpc.org"],
  polygon: ["gateway.tenderly.co/public/polygon", "polygon.gateway.tenderly.co", "polygon.drpc.org", "rpc-mainnet.matic.quiknode.pro"],
  gnosis: ["gnosis.gateway.tenderly.co", "gnosis.drpc.org", "rpc.gnosischain.com"],
  avalanche: ["api.avax.network/ext/bc/C/rpc", "avalanche.drpc.org"],
  bsc: ["bsc-mainnet.public.blastapi.io", "bsc.drpc.org"],
};

export const hex = (number) => `0x${number.toString(16)}`;
export const big = (word) => (/^0x[0-9a-f]+$/i.test(word ?? "") ? BigInt(word) : 0n);

// Read calls whose answers must be there: a node that has dropped old state gives none.
export function readOld(key, calls, wanted = (answers) => answers) {
  const chain = CHAINS[key];
  const usable = (answers) => { const found = wanted(answers); if (found === null) throw unavailable("missing"); return { found }; };
  const hosts = [...new Set([...(OLD[key] ?? []), ...chain.hosts])];
  return race({ ...chain, hosts }, calls, usable, 2000).then(({ found }) => found);
}
export const readNew = (key, calls, wanted) => read(CHAINS[key], calls, (answers) => { const found = wanted(answers); if (found === null) throw unavailable("missing"); return { found }; }).then(({ found }) => found);

// Once round the nodes, for a call that a contract may simply not have.
export const readOnce = (key, calls, wanted) => race(CHAINS[key], calls, (answers) => { const found = wanted(answers); if (found === null) throw unavailable("missing"); return { found }; }).then(({ found }) => found);

const asBlock = (raw) => (raw && /^0x/.test(raw.number ?? "") && /^0x/.test(raw.timestamp ?? "") ? {
  number: Number(big(raw.number)), time: Number(big(raw.timestamp)), hash: raw.hash?.toLowerCase(), parent: raw.parentHash?.toLowerCase(), root: raw.stateRoot?.toLowerCase(), txs: raw.transactions?.length ?? 0, first: raw.transactions?.[0] ?? null,
  gasUsed: Number(big(raw.gasUsed)), gasLimit: Number(big(raw.gasLimit)), baseFee: raw.baseFeePerGas ? Number(big(raw.baseFeePerGas)) : null, l1: raw.l1BlockNumber ? Number(big(raw.l1BlockNumber)) : null,
} : null);

// One block by number or tag. null means that the chain hasn't reached it.
export async function blockAt(key, height = "latest") {
  const tag = typeof height === "number" ? hex(height) : height;
  const call = [["eth_getBlockByNumber", [tag, false]]];
  if (typeof height !== "number") return readNew(key, call, ([raw]) => asBlock(raw));
  return readOld(key, call, ([raw]) => asBlock(raw)).catch(async (error) => {
    const latest = await readNew(key, [["eth_blockNumber", []]], ([word]) => Number(big(word)) || null);
    if (height > latest) return { missing: true, latest };
    throw error;
  });
}

// The last block at or before a moment, found by narrowing in on the block's own times.
export async function blockNear(key, time) {
  let high = await blockAt(key, "latest");
  if (time >= high.time) return high;
  let low = { number: 1, ...(await blockAt(key, 1)) };
  if (time <= low.time) return low;
  for (let i = 0; i < 24 && high.number - low.number > 1; i += 1) {
    const share = (time - low.time) / Math.max(1, high.time - low.time);
    const guess = i % 4 === 3 ? Math.floor((low.number + high.number) / 2) : low.number + Math.floor(share * (high.number - low.number));
    const next = await blockAt(key, Math.min(high.number - 1, Math.max(low.number + 1, guess)));
    if (next.time <= time) low = next; else high = next;
    if (low.time === time && high.number - low.number <= 1) break;
  }
  return low;
}

// The Ethereum block that an OP Stack block was built on, from the data of its first transaction.
export async function originOf(key, block) {
  // OP Mainnet started to keep it with its Bedrock upgrade.
  if (key === "optimism" && block.number < 105_235_063) return null;
  const tx = await readOld(key, [["eth_getTransactionByHash", [block.first]]], ([raw]) => (raw?.input ? raw : null));
  const data = tx.input.slice(2).toLowerCase();
  const at = (from, bytes) => `0x${data.slice(from * 2, (from + bytes) * 2)}`;
  // The first form pads each value to 32 bytes; later ones pack them.
  if (data.startsWith("015d8eb9")) return { number: Number(BigInt(at(4, 32))), time: Number(BigInt(at(36, 32))), hash: at(100, 32) };
  return { time: Number(BigInt(at(20, 8))), number: Number(BigInt(at(28, 8))), hash: at(100, 32) };
}
