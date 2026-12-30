import { badInput, notCovered, notFound, unavailable } from "../../lib/errors.js";
import { fetchJson, whenFree } from "../../lib/upstream.js";
import { inUnits } from "./rpc.js";

const EXPLORERS = ["mempool.space", "blockstream.info"];
const SOLANA = "solana-rpc.publicnode.com";
// The one free node that lists the tokens an address holds.
const SOLANA_TOKENS = "api.mainnet-beta.solana.com";
const TRON = "api.trongrid.io";
const LETTERS = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
// A Tron address is an Ethereum one behind a 41, with a four byte checksum.
const inHex = (address) => [...address].reduce((sum, letter) => sum * 58n + BigInt(LETTERS.indexOf(letter)), 0n).toString(16).padStart(50, "0").slice(2, 42);
const TRON_USDT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]+$/;
const BITCOIN_ADDRESS = /^(?:bc1[02-9ac-hj-np-z]{8,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/;
const now = () => new Date().toISOString();
const minute = (iso) => iso.slice(0, 16).replace("T", " ");

export function otherChain(text) {
  if (/\b(?:bitcoin|btc)\b/i.test(text) && !/cash|\bsv\b|testnet|signet/i.test(text)) return "bitcoin";
  if (/\b(?:tron|trx|trc-?20)\b/i.test(text) && !/shasta|nile/i.test(text)) return "tron";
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

async function solana(method, params, host = SOLANA) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  const { data } = await whenFree(() => fetchJson(`https://${host}/`, { name: "Solana", hosts: [host], method: "POST", headers: { "content-type": "application/json" }, body, timeoutMs: 9000 }), [1000, 3000, 6000]);
  if (!data || data.error || !("result" in data)) throw data?.error?.code === -32602 ? badInput("Solana can't read that address or signature.") : unavailable("Solana could not answer that. Try again shortly.");
  return data.result;
}

const held = (fields, exact, coin, where) => ({
  ...fields, ens_name: null, balance: Number(exact), balance_exact: exact, token_symbol: coin, token_contract: null, as_of: now(),
  answer: `${exact} ${coin}. ${fields.address} held ${exact} ${coin} on ${where}, ${minute(now())} UTC.`,
});

async function tronBalance(address, token) {
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) throw badInput("That isn't a Tron address.");
  const usdt = token && (/^(?:usdt|tether(?: usd)?|usdt[- ]?trc-?20)$/i.test(token) || token === TRON_USDT);
  if (token && !usdt && !/^(?:trx|tron|native(?: coin| token)?|coin)$/i.test(token)) throw notCovered("On Tron I read TRX and USDT balances only.");
  const ask = (path, body) => whenFree(() => fetchJson(`https://${TRON}/wallet/${path}`, { name: "Tron", hosts: [TRON], method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, visible: true }), timeoutMs: 8000 }), [1200, 3000]);
  const { data } = usdt
    ? await ask("triggerconstantcontract", { owner_address: address, contract_address: TRON_USDT, function_selector: "balanceOf(address)", parameter: inHex(address).padStart(64, "0") })
    : await ask("getaccount", { address });
  // An address that has never been used comes back empty, so it holds nothing.
  const units = usdt ? `0x${data?.constant_result?.[0]}` : String(data?.balance ?? 0);
  if (!data || data.Error || !/^(?:\d+|0x[0-9a-f]{64})$/i.test(units)) throw unavailable("Tron sent an unreadable answer. Try again shortly.");
  const found = held({ address, chain: "Tron", block_number: null, source: TRON }, inUnits(BigInt(units), 6), usdt ? "USDT" : "TRX", "Tron");
  return usdt ? { ...found, token_contract: TRON_USDT } : found;
}

// The dollar tokens on Solana. Any other token goes by its mint address.
const MINTS = { USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB" };
async function solanaToken(address, token) {
  const mint = MINTS[token.toUpperCase()] ?? (BASE58.test(token) && token.length >= 32 && token.length <= 44 ? token : null);
  if (!mint) throw notCovered("On Solana I read SOL, USDC and USDT, or a token by its mint address.");
  const { context, value } = await solana("getTokenAccountsByOwner", [address, { mint }, { encoding: "jsonParsed", commitment: "finalized" }], SOLANA_TOKENS);
  if (!Array.isArray(value)) throw unavailable("Solana sent an unreadable answer. Try again shortly.");
  const amounts = value.map((one) => one.account?.data?.parsed?.info?.tokenAmount);
  if (amounts.some((one) => !/^\d+$/.test(one?.amount ?? "") || !Number.isInteger(one.decimals))) throw unavailable("Solana sent an unreadable answer. Try again shortly.");
  const exact = inUnits(amounts.reduce((sum, { amount }) => sum + BigInt(amount), 0n), amounts[0]?.decimals ?? 6);
  const coin = Object.keys(MINTS).find((key) => MINTS[key] === mint) ?? "tokens";
  return { ...held({ address, chain: "Solana", block_number: context?.slot ?? null, source: SOLANA_TOKENS }, exact, coin, `Solana at slot ${context?.slot}`), token_contract: mint };
}

export async function otherBalance(chain, { address: raw, token: asked }) {
  const address = raw.trim();
  const token = asked?.trim();
  if (chain === "tron") return tronBalance(address, token);
  if (chain === "solana" && token && !/^(?:sol|solana|native(?: coin| token)?|coin)$/i.test(token)) {
    if (!BASE58.test(address) || address.length < 32 || address.length > 44) throw badInput("That isn't a Solana address.");
    return solanaToken(address, token);
  }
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
  if (chain === "tron") throw notCovered("On Tron I read balances, not transactions.");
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
  if (chain === "tron") throw notCovered("Tron has no gas price in gwei. It charges energy and bandwidth, burned as TRX.");
  if (chain === "solana") return { chain: "Solana", gas_price_gwei: null, base_fee_lamports: 5000, as_of: now(), source: "Solana's fixed base fee", answer: "Solana has no gas price in gwei. Each signature costs a fixed 5,000 lamports (0.000005 SOL), plus an optional priority fee." };
  const { data } = await fetchJson("https://mempool.space/api/v1/fees/recommended", { name: "mempool.space", hosts: ["mempool.space"] });
  if (!Number.isFinite(data?.fastestFee)) throw notFound("No Bitcoin fee estimate is available right now.");
  return { chain: "Bitcoin", gas_price_gwei: null, fee_sat_per_vb: data.fastestFee, as_of: now(), source: "mempool.space", answer: `${data.fastestFee} sat/vB for the next block, and ${data.hourFee} sat/vB within an hour, from mempool.space at ${minute(now())} UTC. Bitcoin fees are in satoshis per virtual byte, not gwei.` };
}
