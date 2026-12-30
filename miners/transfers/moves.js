import { unavailable } from "../../lib/errors.js";
import { fetchJson, whenFree } from "../../lib/upstream.js";
import { base58 } from "../chain/base58.js";
import { CHAINS } from "../chain/chains.js";
import { readSymbol } from "../chain/reads.js";
import { inUnits, read } from "../chain/rpc.js";
import { findTransaction } from "../risk/onchain.js";

// Every reader gives { chain, coin, status, block, time, confirmations, from, moves: [{ from, to, amount, token, contract, fake }] }.
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const DEPOSIT = "0xe1fffcc4923d04b559f4d29a8bfc6cda04eb5b0d3c460751c2402c5c5cc9109c";
const big = (hex) => (/^0x[0-9a-f]+$/i.test(hex ?? "") ? BigInt(hex) : 0n);
const wallet = (word) => `0x${(word ?? "").slice(-40).toLowerCase()}`;
const iso = (seconds) => (Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : null);
const FAMOUS = /^(?:usdt|usdc|dai|weth|wbtc|busd|usd₮0?|usdt0|pyusd|link|uni|shib)$/i;

export async function readEvm(hash, text) {
  const found = await findTransaction(hash, text);
  if (!found) return null;
  const { tx, receipt, chain } = found;
  const block = receipt ? Number(big(receipt.blockNumber)) : null;
  const logs = (receipt?.logs ?? []).slice(0, 600);
  const tokens = [...new Set(logs.filter(({ topics }) => topics?.[0] === TRANSFER && topics.length === 3).map(({ address }) => address.toLowerCase()))].slice(0, 8);
  const [head, stamp, ...details] = await Promise.all([
    block === null ? null : read(chain, [["eth_blockNumber", []]], ([height]) => ({ height: Number(big(height)) })).catch(() => null),
    block === null ? null : read(chain, [["eth_getBlockByNumber", [receipt.blockNumber, false]]], ([one]) => { if (!one?.timestamp) throw unavailable("missing"); return { at: Number(big(one.timestamp)) }; }).catch(() => null),
    ...tokens.map((address) => read(chain, [["eth_call", [{ to: address, data: "0x313ce567" }, "latest"]], ["eth_call", [{ to: address, data: "0x95d89b41" }, "latest"]]], ([decimals, symbol]) => ({ address, decimals: Math.min(Number(big(decimals)), 36), symbol: readSymbol(symbol) })).catch(() => ({ address, decimals: null, symbol: null }))),
  ]);
  const failed = receipt?.status === "0x0";
  const value = big(tx.value);
  const known = new Map(Object.entries(chain.tokens).map(([symbol, address]) => [address, symbol]));
  const moves = failed ? [] : [
    ...(value > 0n && tx.to ? [{ from: tx.from.toLowerCase(), to: tx.to.toLowerCase(), amount: inUnits(value, 18), token: chain.coin, contract: null }] : []),
    ...logs.filter(({ topics }) => topics?.[0] === TRANSFER && topics.length >= 3).map(({ address, topics, data }) => {
      const nft = topics.length === 4;
      const detail = details.find((one) => one?.address === address.toLowerCase());
      const symbol = detail?.symbol ?? null;
      // A famous symbol on a contract that isn't the known one is how fake tokens look.
      const fake = !nft && symbol && FAMOUS.test(symbol) && !known.has(address.toLowerCase()) && known.size > 1 && [...known.values()].includes(symbol.toUpperCase());
      return { from: wallet(topics[1]), to: wallet(topics[2]), amount: nft ? "1" : detail?.decimals === null || !detail ? null : inUnits(big(data), detail.decimals), token: nft ? `NFT #${big(topics[3])}` : symbol ?? "tokens", contract: address.toLowerCase(), ...(fake ? { fake: true } : {}) };
    }),
  ];
  const wrapped = logs.some(({ topics }) => topics?.[0] === DEPOSIT);
  return { chain: chain.name, coin: chain.coin, status: !receipt ? "pending" : failed ? "failed" : "confirmed", block, time: iso(stamp?.at), confirmations: head?.height && block ? Math.max(1, head.height - block + 1) : null, from: tx.from.toLowerCase(), to: tx.to?.toLowerCase() ?? null, moves, wrapped, called: tx.to && !moves.some(({ contract }) => contract === tx.to.toLowerCase()) && logs.length > 0 };
}

export async function readBitcoin(hash) {
  let missing = 0;
  for (const host of ["mempool.space", "blockstream.info"]) {
    try {
      const { status, data } = await fetchJson(`https://${host}/api/tx/${hash}`, { name: host, hosts: [host], timeoutMs: 7000 });
      if (status !== 200 || data?.txid !== hash) { missing += 1; continue; }
      const tip = data.status?.confirmed ? await fetchJson(`https://${host}/api/blocks/tip/height`, { name: host, hosts: [host], timeoutMs: 5000 }).then((one) => Number(one.data)).catch(() => null) : null;
      const senders = [...new Set(data.vin.map(({ prevout }) => prevout?.scriptpubkey_address ?? (prevout?.scriptpubkey_type === "p2pk" ? `public key ${prevout.scriptpubkey.slice(2, 12)}...` : null)).filter(Boolean))];
      // The earliest payments went to a bare public key, which has no address.
      const paid = data.vout.filter(({ value }) => value > 0).map((out) => ({ ...out, scriptpubkey_address: out.scriptpubkey_address ?? (out.scriptpubkey_type === "p2pk" ? `public key ${out.scriptpubkey.slice(2, 12)}...` : null) })).filter(({ scriptpubkey_address: address }) => address);
      const change = paid.length > 1 ? new Set(senders) : new Set();
      return {
        chain: "Bitcoin", coin: "BTC", status: data.status?.confirmed ? "confirmed" : "pending", block: data.status?.block_height ?? null, time: iso(data.status?.block_time), confirmations: tip && data.status?.block_height ? tip - data.status.block_height + 1 : null, from: senders[0] ?? null, senders, to: null,
        moves: paid.map(({ scriptpubkey_address: to, value }) => ({ from: senders[0] ?? "newly mined coins", to, amount: inUnits(BigInt(value), 8), token: "BTC", contract: null, ...(change.has(to) ? { change: true } : {}) })),
      };
    } catch { /* the other explorer may answer */ }
  }
  if (missing === 2) return null;
  throw unavailable("The Bitcoin explorers could not answer just now. Try again shortly.");
}

const MINTS = { EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "USDC", Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT", So11111111111111111111111111111111111111112: "wrapped SOL" };
export async function readSolana(signature) {
  const host = "solana-rpc.publicnode.com";
  const ask = async (hostname, method, params) => { const { data } = await fetchJson(`https://${hostname}/`, { name: "Solana", hosts: [hostname], method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), timeoutMs: 9000 }); if (!data || data.error || !("result" in data)) throw unavailable("Solana could not answer that. Try again shortly."); return data.result; };
  const params = [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }];
  const found = await whenFree(() => ask(host, "getTransaction", params)).catch(() => null) ?? await whenFree(() => ask("api.mainnet-beta.solana.com", "getTransaction", params));
  if (!found) return null;
  const { meta, transaction, slot, blockTime } = found;
  const keys = transaction.message.accountKeys.map((one) => one.pubkey ?? one);
  const steps = [...transaction.message.instructions, ...(meta.innerInstructions ?? []).flatMap(({ instructions }) => instructions)];
  const accounts = new Map([...(meta.preTokenBalances ?? []), ...(meta.postTokenBalances ?? [])].map((one) => [keys[one.accountIndex], one]));
  const failed = meta.err !== null;
  const moves = failed ? [] : steps.flatMap(({ program, parsed }) => {
    const info = parsed?.info;
    if (program === "system" && /^transfer/.test(parsed?.type ?? "")) return [{ from: info.source, to: info.destination, amount: inUnits(BigInt(info.lamports), 9), token: "SOL", contract: null }];
    if (/^spl-token/.test(program ?? "") && /^transfer(?:Checked)?/.test(parsed?.type ?? "")) {
      const [source, target] = [accounts.get(info.source), accounts.get(info.destination)];
      const mint = info.mint ?? source?.mint ?? target?.mint ?? null;
      const decimals = info.tokenAmount?.decimals ?? (source ?? target)?.uiTokenAmount?.decimals;
      const units = info.tokenAmount?.amount ?? info.amount;
      return [{ from: source?.owner ?? info.authority ?? info.source, to: target?.owner ?? info.destination, amount: decimals === undefined ? null : inUnits(BigInt(units), decimals), token: MINTS[mint] ?? "tokens", contract: mint }];
    }
    return [];
  });
  return { chain: "Solana", coin: "SOL", status: failed ? "failed" : "confirmed", block: slot, time: iso(blockTime), confirmations: null, from: keys[0], to: null, moves };
}

const sha = async (bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
// A Tron address is 0x41, the 20 bytes and a checksum, in base 58.
export async function tronAddress(hex) {
  const body = Uint8Array.from(`41${hex.replace(/^0x/, "").slice(-40)}`.match(/../g), (byte) => parseInt(byte, 16));
  const check = (await sha(await sha(body))).slice(0, 4);
  return base58(Uint8Array.from([...body, ...check]));
}
const TRON_TOKENS = { TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t: ["USDT", 6], TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8: ["USDC", 6], TUpMhErZL2fhh4sVNULAbNKLokS4GjC1F4: ["TUSD", 18] };
export async function readTron(hash) {
  const host = "api.trongrid.io";
  const ask = (path, body) => whenFree(() => fetchJson(`https://${host}/${path}`, { name: "Tron", hosts: [host], method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), timeoutMs: 8000 }), [1200, 3000, 6000]).then(({ data }) => data);
  const tx = await ask("wallet/gettransactionbyid", { value: hash, visible: true });
  if (!tx?.txID) return null;
  const info = await ask("wallet/gettransactioninfobyid", { value: hash }).catch(() => null);
  const head = await ask("wallet/getnowblock", {}).then((one) => one?.block_header?.raw_data?.number).catch(() => null);
  const [{ type, parameter }] = tx.raw_data.contract;
  const { value } = parameter;
  const failed = (tx.ret?.[0]?.contractRet ?? "SUCCESS") !== "SUCCESS";
  const moves = [];
  if (!failed && type === "TransferContract") moves.push({ from: value.owner_address, to: value.to_address, amount: inUnits(BigInt(value.amount), 6), token: "TRX", contract: null });
  if (!failed) for (const log of (info?.log ?? []).slice(0, 60)) {
    if (`0x${log.topics?.[0]}` !== TRANSFER || log.topics.length !== 3) continue;
    const contract = await tronAddress(log.address);
    const [token, decimals] = TRON_TOKENS[contract] ?? ["tokens", null];
    moves.push({ from: await tronAddress(log.topics[1]), to: await tronAddress(log.topics[2]), amount: decimals === null ? null : inUnits(big(`0x${log.data}`), decimals), token, contract });
  }
  return { chain: "Tron", coin: "TRX", status: failed ? "failed" : info?.blockNumber ? "confirmed" : "pending", block: info?.blockNumber ?? null, time: info?.blockTimeStamp ? new Date(info.blockTimeStamp).toISOString() : null, confirmations: head && info?.blockNumber ? head - info.blockNumber + 1 : null, from: value.owner_address, to: value.to_address ?? value.contract_address ?? null, moves };
}
export const CHAIN_NAMES = Object.values(CHAINS).map(({ name }) => name);
