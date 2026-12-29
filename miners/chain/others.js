import { badInput, notCovered, notFound, unavailable } from "../../lib/errors.js";
import { fetchJson, whenFree } from "../../lib/upstream.js";
import { inUnits } from "./rpc.js";

const EXPLORERS = ["mempool.space", "blockstream.info"];
const SOLANA = "solana-rpc.publicnode.com";
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]+$/;
const BITCOIN_ADDRESS = /^(?:bc1[02-9ac-hj-np-z]{8,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/;
const now = () => new Date().toISOString();
const minute = (iso) => iso.slice(0, 16).replace("T", " ");

export function otherChain(text) {
  if (/\b(?:bitcoin|btc)\b/i.test(text) && !/cash|\bsv\b|testnet|signet/i.test(text)) return "bitcoin";
  if (/\b(?:solana|sol)\b/i.test(text) && !/devnet|testnet/i.test(text)) return "solana";
  return null;
}

// Ask one explorer, then the other. "missing" needs both to say so.
async function explorer(path) {
  let missing = 0;
  let last;
  for (const host of EXPLORERS) {
    try {
      const { status, data } = await fetchJson(`https://${host}/api/${path}`, { name: host, hosts: [host], timeoutMs: 6000 });
      if (status === 200) return { data, host };
      missing += 1;
    } catch (error) {
      last = error;
    }
  }
  if (missing === EXPLORERS.length) return { data: null, host: EXPLORERS.join(", ") };
  throw last;
}

async function solana(method, params) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  const { data } = await whenFree(() => fetchJson(`https://${SOLANA}/`, { name: "Solana", hosts: [SOLANA], method: "POST", headers: { "content-type": "application/json" }, body, timeoutMs: 9000 }), [1000, 3000, 6000]);
  if (!data || data.error || !("result" in data)) throw data?.error?.code === -32602 ? badInput("Solana can't read that address or signature.") : unavailable("Solana could not answer that. Try again shortly.");
  return data.result;
}

const held = (fields, exact, coin, where) => ({
  ...fields, ens_name: null, balance: Number(exact), balance_exact: exact, token_symbol: coin, token_contract: null, as_of: now(),
  answer: `${exact} ${coin}. ${fields.address} held ${exact} ${coin} on ${where}, ${minute(now())} UTC.`,
});

export async function otherBalance(chain, { address: raw, token }) {
  const address = raw.trim();
  const coin = chain === "bitcoin" ? "BTC" : "SOL";
  if (token && !new RegExp(`^(?:${coin}|${chain}|native(?: coin| token)?|coin)$`, "i").test(token)) throw notCovered(`On ${chain === "bitcoin" ? "Bitcoin" : "Solana"} I read the ${coin} balance only.`);
  if (chain === "bitcoin") {
    if (!BITCOIN_ADDRESS.test(address)) throw badInput("That isn't a Bitcoin address.");
    const { data, host } = await explorer(`address/${address}`);
    const { funded_txo_sum: funded, spent_txo_sum: spent } = data?.chain_stats ?? {};
    if (!Number.isInteger(funded) || !Number.isInteger(spent)) throw unavailable(`${host} sent an unreadable answer. Try again shortly.`);
    return held({ address, chain: "Bitcoin", block_number: null, source: host }, inUnits(BigInt(funded - spent), 8), coin, "Bitcoin in confirmed transactions");
  }
  if (!BASE58.test(address) || address.length < 32 || address.length > 44) throw badInput("That isn't a Solana address.");
  const { context, value } = await solana("getBalance", [address, { commitment: "finalized" }]);
  if (!Number.isInteger(value)) throw unavailable("Solana sent an unreadable answer. Try again shortly.");
  return held({ address, chain: "Solana", block_number: context?.slot ?? null, source: SOLANA }, inUnits(BigInt(value), 9), coin, `Solana at slot ${context?.slot}`);
}

export async function otherTransaction(chain, { tx_hash: raw }) {
  const hash = raw.trim();
  const base = { tx_hash: hash, chain: chain === "bitcoin" ? "Bitcoin" : "Solana", from: null, to: null, block_number: null, value_eth: null };
  if (chain === "bitcoin") {
    if (!/^[0-9a-f]{64}$/i.test(hash)) throw badInput("A Bitcoin transaction id has 64 hex digits.");
    const { data, host } = await explorer(`tx/${hash.toLowerCase()}`);
    if (!data) return { ...base, status: "not_found", source: host, answer: `Not found. Two Bitcoin explorers have no transaction ${hash}.` };
    if (data.txid !== hash.toLowerCase() || typeof data.status?.confirmed !== "boolean") throw unavailable(`${host} sent an unreadable answer. Try again shortly.`);
    const value = inUnits(BigInt(data.vout.reduce((sum, out) => sum + out.value, 0)), 8);
    const { confirmed, block_height: block = null } = data.status;
    return {
      ...base, status: confirmed ? "confirmed" : "pending", block_number: block, value_btc: Number(value), fee_sats: data.fee, coin: "BTC", source: host,
      answer: `${confirmed ? `Confirmed. It is in Bitcoin block ${block}` : "Pending. It is waiting to be put in a Bitcoin block"}, with outputs of ${value} BTC and a fee of ${data.fee} sats.`,
    };
  }
  if (!BASE58.test(hash) || hash.length < 64 || hash.length > 90) throw badInput("That isn't a Solana transaction signature.");
  const found = await solana("getTransaction", [hash, { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]);
  if (!found) return { ...base, status: "not_found", source: SOLANA, answer: `Not found. The Solana node I ask has no transaction ${hash}. It may be too new or no longer kept there.` };
  const failed = found.meta?.err !== null;
  const from = found.transaction?.message?.accountKeys?.[0] ?? null;
  return { ...base, status: failed ? "reverted" : "confirmed", from, block_number: found.slot, coin: "SOL", source: SOLANA, answer: `${failed ? "Failed. It was included but did not succeed" : "Confirmed. It succeeded"} in Solana slot ${found.slot}${from ? `, signed by ${from}` : ""}.` };
}

export async function otherFee(chain) {
  if (chain === "solana") return { chain: "Solana", gas_price_gwei: null, base_fee_lamports: 5000, as_of: now(), source: "Solana's fixed base fee", answer: "Solana has no gas price in gwei. Each signature costs a fixed 5,000 lamports (0.000005 SOL), plus an optional priority fee." };
  const { data } = await fetchJson("https://mempool.space/api/v1/fees/recommended", { name: "mempool.space", hosts: ["mempool.space"] });
  if (!Number.isFinite(data?.fastestFee)) throw notFound("No Bitcoin fee estimate is available right now.");
  return { chain: "Bitcoin", gas_price_gwei: null, fee_sat_per_vb: data.fastestFee, as_of: now(), source: "mempool.space", answer: `${data.fastestFee} sat/vB for the next block, and ${data.hourFee} sat/vB within an hour, from mempool.space at ${minute(now())} UTC. Bitcoin fees are in satoshis per virtual byte, not gwei.` };
}
