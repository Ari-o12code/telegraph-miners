import { fetchJson } from "../../lib/upstream.js";
import { CHAINS, parseChain } from "../chain/chains.js";
import { inUnits, race, read } from "../chain/rpc.js";
import { readSymbol } from "../chain/reads.js";
import { unavailable } from "../../lib/errors.js";
import { known, mixer } from "./places.js";

const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const APPROVAL = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const APPROVE_ALL = "0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31";
const UNLIMITED = 2n ** 128n;
const MAINS = Object.values(CHAINS).filter(({ id }) => id !== CHAINS.sepolia.id);
const STABLE = /^(?:USD[CT₮]?0?|USDC\.E|DAI|USDS|PYUSD|FDUSD|USDE)$/i;
const LARGE_USD = 1_000_000;
const LARGE_COIN = { ETH: 300, BNB: 1000, AVAX: 30_000, POL: 1_000_000, xDAI: 1_000_000 };

const big = (hex) => (/^0x[0-9a-f]+$/i.test(hex ?? "") ? BigInt(hex) : 0n);
const wallet = (word) => `0x${(word ?? "").slice(-40).toLowerCase()}`;
const lower = (text) => (typeof text === "string" ? text.toLowerCase() : null);
// Thousands separators, and only as many decimals as matter.
const comma = (text) => (Number(text) < 1 ? String(Number(Number(text).toPrecision(4))) : Number(text).toLocaleString("en-US", { maximumFractionDigits: Number(text) < 10_000 ? 4 : 0 }));

async function onChain(hash, chain) {
  return race(chain, [["eth_getTransactionByHash", [hash]], ["eth_getTransactionReceipt", [hash]]], ([tx, receipt]) => {
    if (tx?.hash?.toLowerCase() !== hash) throw unavailable("missing");
    return { tx, receipt, chain };
  });
}

export function namedChain(text) {
  try {
    return parseChain(text);
  } catch {
    return null;
  }
}

// The transaction on the chain that is named, or on whichever chain has it.
export async function findTransaction(hash, text) {
  const named = namedChain(text);
  const tries = (named ? [named] : MAINS).map((chain) => onChain(hash, chain));
  try {
    return await Promise.any(tries);
  } catch {
    return named && named.id !== CHAINS.sepolia.id ? Promise.any(MAINS.filter((chain) => chain !== named).map((chain) => onChain(hash, chain))).catch(() => null) : null;
  }
}

async function onSourcify(chain, address) {
  const { status, data } = await fetchJson(`https://sourcify.dev/server/v2/contract/${chain.id}/${address}`, { name: "Sourcify", hosts: ["sourcify.dev"], timeoutMs: 6000 });
  return status === 404 ? false : Boolean(data?.match);
}

// Facts about one address: whether it is a contract, and whether it has ever sent anything.
async function lookAt(chain, address) {
  const { code, sent } = await read(chain, [["eth_getCode", [address, "latest"]], ["eth_getTransactionCount", [address, "latest"]]], ([code, sent]) => ({ code: typeof code === "string" ? code : null, sent: Number(big(sent)) }));
  const contract = code !== null && code.length > 2 && !code.startsWith("0xef0100");
  return { contract, delegated: code?.startsWith("0xef0100") ?? false, sent, verified: contract && !known(address) ? await onSourcify(chain, address).catch(() => null) : null };
}

const tokenOf = (chain, address) => read(chain, [["eth_call", [{ to: address, data: "0x313ce567" }, "latest"]], ["eth_call", [{ to: address, data: "0x95d89b41" }, "latest"]]], ([decimals, symbol]) => ({ decimals: Math.min(Number(big(decimals)), 36), symbol: readSymbol(symbol) }));

// Read what a transaction did and list what is risky about it.
export async function readTransaction({ tx, receipt, chain }) {
  const from = lower(tx.from);
  const to = lower(tx.to);
  const logs = (receipt?.logs ?? []).slice(0, 400).map(({ address, topics, data }) => ({ token: lower(address), topics, data }));
  const moves = logs.filter(({ topics }) => topics?.[0] === TRANSFER && topics.length >= 3).map(({ token, topics, data }) => ({ token, from: wallet(topics[1]), to: wallet(topics[2]), amount: topics.length === 3 ? big(data) : 1n, nft: topics.length === 4 }));
  const approvals = logs.filter(({ topics }) => topics?.[0] === APPROVAL && topics.length === 3).map(({ token, topics, data }) => ({ token, owner: wallet(topics[1]), spender: wallet(topics[2]), amount: big(data) }));
  const operators = logs.filter(({ topics, data }) => topics?.[0] === APPROVE_ALL && topics.length === 3 && big(data) === 1n).map(({ token, topics }) => ({ token, owner: wallet(topics[1]), spender: wallet(topics[2]) }));
  const direct = to === moves[0]?.token || to === approvals[0]?.token || to === operators[0]?.token;
  // A person cares who got the money and who may spend it, so those come first.
  const people = [...new Set([from, to, ...(direct ? moves.flatMap((move) => [move.from, move.to]) : moves.map((move) => move.to)), ...[...approvals, ...operators].map(({ spender }) => spender)].filter((address) => address && !/^0x0{40}$/.test(address)))].slice(0, 24);
  const value = big(tx.value);
  const main = direct && moves.length === 1 ? moves[0] : null;
  const target = approvals.find(({ owner }) => owner === from)?.spender ?? operators.find(({ owner }) => owner === from)?.spender ?? main?.to ?? to;
  const token = main && !main.nft ? await tokenOf(chain, main.token).catch(() => null) : null;
  const [there, sender] = await Promise.all([target ? lookAt(chain, target).catch(() => null) : null, lookAt(chain, from).catch(() => null)]);
  const signals = [];
  const add = (weight, note) => signals.push({ weight, note });
  const name = (address) => known(address) ?? mixer(address) ?? address;

  for (const { spender, amount } of approvals.filter(({ owner, amount }) => owner === from && amount > 0n && direct).slice(0, 3)) {
    const all = amount >= UNLIMITED;
    if (known(spender)) add(all ? 0.15 : 0.05, `it lets ${name(spender)}, a well-known contract, spend ${all ? "any amount of" : "a set amount of"} the sender's tokens`);
    else if (there && !there.contract) add(0.85, `it lets ${spender}, a personal wallet and not a contract, spend ${all ? "any amount of " : ""}the sender's tokens, which is how drainers work`);
    else add(all ? (there?.verified === true ? 0.4 : 0.7) : 0.3, `it lets ${spender}${there?.verified === false ? ", whose code isn't published," : ""} spend ${all ? "any amount of" : "a set amount of"} the sender's tokens`);
  }
  for (const { spender } of operators.filter(({ owner }) => owner === from).slice(0, 2)) add(known(spender) ? 0.15 : there?.verified ? 0.4 : 0.7, `it lets ${name(spender)} move every item the sender holds in one NFT collection`);
  const zero = moves.filter(({ amount, from: owner, nft }) => !nft && amount === 0n && owner !== from);
  if (zero.length > 0) add(0.85, `it moves zero tokens out of ${zero.length === 1 ? "a wallet that didn't sign it" : `${zero.length} wallets that didn't sign it`}, the mark of address poisoning`);
  if (main && !main.nft && main.amount > 0n && main.from !== from) add(0.45, `the sender moved tokens out of another wallet, ${main.from}, using an earlier approval`);
  const coins = Number(inUnits(value, 18));
  if (coins >= (LARGE_COIN[chain.coin] ?? Infinity)) add(0.3, `it is large, ${comma(inUnits(value, 18))} ${chain.coin}`);
  const paid = token && main ? inUnits(main.amount, token.decimals) : null;
  if (paid && STABLE.test(token.symbol ?? "") && Number(paid) >= LARGE_USD) add(0.3, `it is large, ${comma(paid)} ${token.symbol}`);
  if (there?.contract && there.verified === false && approvals.length + operators.length === 0) add(0.25, `the contract it used, ${target}, has no published source code on Sourcify`);
  if (there && !there.contract && there.sent === 0 && !zero.length) add(0.2, `the receiving wallet has never sent a transaction`);
  if (sender?.delegated) add(0.15, "the sender's wallet hands its actions to a contract (EIP-7702)");
  if (receipt?.status === "0x0") add(0.1, "it failed, so nothing moved but the fee");
  if (!tx.to) add(0.25, "it created a new contract");

  const did = !tx.to ? "created a contract" : receipt?.status === "0x0" ? `tried to call ${name(to)}`
    : approvals.some(({ owner }) => owner === from) && direct ? `approved ${name(approvals.find(({ owner }) => owner === from).spender)} to spend a token`
      : main && !main.nft && token ? `sent ${comma(paid)} ${token.symbol ?? "tokens"} to ${name(main.to)}`
        : value > 0n ? `sent ${comma(inUnits(value, 18))} ${chain.coin} to ${name(to)}` : `called ${name(to)}`;
  return { people, signals, did, from, chain: chain.name, target, block: receipt ? Number(big(receipt.blockNumber)) : null, state: receipt ? (receipt.status === "0x0" ? "reverted" : "confirmed") : "pending" };
}

const EXPLORER = "mempool.space";
export async function readBitcoin(hash) {
  const { status, data } = await fetchJson(`https://${EXPLORER}/api/tx/${hash}`, { name: EXPLORER, hosts: [EXPLORER], timeoutMs: 8000 });
  if (status !== 200 || data?.txid !== hash) return null;
  const outs = data.vout.map(({ scriptpubkey_address: address, value }) => ({ address, value })).filter(({ address }) => address);
  const senders = [...new Set(data.vin.map(({ prevout }) => prevout?.scriptpubkey_address).filter(Boolean))];
  const total = outs.reduce((sum, { value }) => sum + value, 0) / 1e8;
  const signals = [];
  const equal = Math.max(0, ...Object.values(Object.groupBy(outs, ({ value }) => value)).map((same) => same.length));
  if (equal >= 5 && senders.length >= 5) signals.push({ weight: 0.6, note: `${equal} outputs are the same size and ${senders.length} wallets paid in, the shape of a CoinJoin mix` });
  if (total >= 50) signals.push({ weight: 0.3, note: `it is large, ${comma(total.toFixed(8))} BTC` });
  if (!data.status?.confirmed) signals.push({ weight: 0.15, note: "it isn't in a block yet" });
  return { people: [...senders, ...outs.map(({ address }) => address)].slice(0, 200), signals, did: `sent ${comma(String(total))} BTC from ${senders.length} ${senders.length === 1 ? "wallet" : "wallets"} to ${outs.length}`, from: senders[0] ?? null, chain: "Bitcoin", target: outs[0]?.address ?? null, block: data.status?.block_height ?? null, state: data.status?.confirmed ? "confirmed" : "pending" };
}
