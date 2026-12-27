import { badInput, notCovered, notFound, unavailable } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";
import { findWallet, parseAddress } from "./address.js";
import { parseChain } from "./chains.js";
import { LATEST, inUnits, read, readBlock, toBig } from "./rpc.js";

const BEACON = "ethereum-beacon-api.publicnode.com";
const NATIVE = /^(?:native(?: coin| token)?|coin|gas token)$/i;

// ERC-20 symbols come back as an ABI string, or as 32 raw bytes from a few old tokens.
export function readSymbol(word) {
  const hex = (word ?? "").slice(2);
  if (hex.length < 64) return null;
  const long = hex.length >= 192 && BigInt(`0x${hex.slice(0, 64)}`) === 32n;
  const size = long ? Number(BigInt(`0x${hex.slice(64, 128)}`)) : 32;
  if (size > 64) return null;
  const bytes = (long ? hex.slice(128, 128 + size * 2) : hex.slice(0, 64)).match(/../g) ?? [];
  const text = new TextDecoder().decode(Uint8Array.from(bytes, (byte) => parseInt(byte, 16))).replace(/\0+$/, "");
  return !text.includes("\ufffd") && /^[\p{L}\p{N}\p{S}\p{P} ]{1,32}$/u.test(text) ? text : null;
}
const sameSymbol = (found, wanted) => found !== null && found.toUpperCase().replace("₮", "T").replace(/(?:\.E|0)$/, "") === wanted;

function parseToken(text, chain) {
  if (!text || NATIVE.test(text) || text.toUpperCase() === chain.coin.toUpperCase() || (chain.id === 137 && /^matic$/i.test(text))) return null;
  if (/^0x/i.test(text)) return { address: parseAddress(text, "token"), symbol: null };
  const symbol = text.toUpperCase().replace(/^\$/, "");
  if (!Object.hasOwn(chain.tokens, symbol)) throw notCovered(`I don't know the ${text.slice(0, 20)} contract on ${chain.name}. Send its address.`);
  return { address: chain.tokens[symbol], symbol };
}

export async function walletBalance({ address: rawAddress, chain: rawChain, token: rawToken }) {
  const chain = parseChain(rawChain);
  const token = parseToken(rawToken, chain);
  const { address, name } = await findWallet(rawAddress);
  const call = (data) => ["eth_call", [{ to: token.address, data }, "latest"]];
  const calls = token ? [call(`0x70a08231${address.slice(2).padStart(64, "0")}`), call("0x313ce567"), call("0x95d89b41"), LATEST] : [["eth_getBalance", [address, "latest"]], LATEST];
  const found = await read(chain, calls, (results) => {
    const block = readBlock(results.at(-1), chain.name);
    if (!token) return { block, exact: inUnits(toBig(results[0], chain.name), 18), symbol: chain.coin };
    if (results[1] === "0x") throw notFound(`${token.address} is not a token contract on ${chain.name}.`);
    const decimals = toBig(results[1], chain.name);
    if (decimals > 36n) throw notFound(`${token.address} is not a token contract on ${chain.name}.`);
    return { block, exact: inUnits(toBig(results[0], chain.name), Number(decimals)), symbol: readSymbol(results[2]) };
  });
  if (token?.symbol && !sameSymbol(found.symbol, token.symbol)) throw unavailable(`The ${token.symbol} contract I know on ${chain.name} no longer answers to that name, so I won't use it.`);
  const symbol = token?.symbol ?? found.symbol ?? "tokens";
  return {
    address,
    ens_name: name,
    chain: chain.name,
    balance: Number(found.exact),
    balance_exact: found.exact,
    token_symbol: symbol,
    token_contract: token?.address ?? null,
    block_number: found.block.number,
    as_of: found.block.time,
    source: found.node,
    answer: `${found.exact} ${symbol}. ${name ? `${name} (${address})` : address} held ${found.exact} ${symbol} on ${chain.name} at block ${found.block.number}, ${found.block.time.slice(0, 16).replace("T", " ")} UTC.`,
  };
}

// Receipts before October 2017 have no status. A failed call then used up all its gas, so gas left over means it worked.
function outcome(tx, { status, gasUsed }) {
  if (status === "0x1") return "confirmed";
  if (status === "0x0") return "reverted";
  return status === undefined && /^0x[0-9a-f]+$/i.test(gasUsed ?? "") && /^0x[0-9a-f]+$/i.test(tx.gas ?? "") && BigInt(gasUsed) < BigInt(tx.gas) ? "confirmed" : null;
}

export async function lookUpTransaction({ tx_hash: rawHash, chain: rawChain }) {
  const hash = rawHash.trim().toLowerCase();
  if (!/^0x[0-9a-f]{64}$/.test(hash)) throw badInput("tx_hash must be 0x followed by 64 hex digits.");
  const chain = parseChain(rawChain);
  const base = { tx_hash: hash, chain: chain.name };
  const calls = [["eth_getTransactionByHash", [hash]], ["eth_getTransactionReceipt", [hash]]];
  let missing = 0;
  let found;
  try {
    found = await read(chain, calls, ([tx, receipt]) => {
      if (tx === null && receipt === null) {
        missing += 1;
        throw unavailable("missing");
      }
      if (tx?.hash?.toLowerCase() !== hash || (receipt && receipt.transactionHash?.toLowerCase() !== hash)) throw unavailable(`${chain.name} answered about another transaction. Try again shortly.`);
      if (receipt && !outcome(tx, receipt)) throw unavailable(`${chain.name} gave no result for that transaction, so I can't tell.`);
      if (!receipt && tx.blockNumber) throw unavailable(`${chain.name} has the transaction but no receipt for it. Try again shortly.`);
      return { tx, receipt };
    });
  } catch (error) {
    // Only say it isn't there when every node says so.
    if (missing < chain.hosts.length) throw missing > 0 ? unavailable(`One ${chain.name} node doesn't have that transaction and the other didn't answer, so I can't tell.`) : error;
    return { ...base, status: "not_found", from: null, to: null, block_number: null, value_eth: null, source: chain.hosts.join(", "), answer: `Not found. Two ${chain.name} nodes have no transaction ${hash}. It may be on another chain, or never have been sent.` };
  }
  const { tx, receipt, node } = found;
  const value = inUnits(toBig(tx.value, chain.name), 18);
  const status = receipt ? outcome(tx, receipt) : "pending";
  const block = receipt ? Number(toBig(receipt.blockNumber, chain.name)) : null;
  const to = tx.to ?? null;
  const lead = { confirmed: "Confirmed", reverted: "Reverted", pending: "Pending" }[status];
  return {
    ...base, status, from: tx.from, to, contract_created: receipt?.contractAddress ?? null, block_number: block, value_eth: Number(value), value_exact: value, coin: chain.coin,
    gas_used: receipt ? Number(toBig(receipt.gasUsed, chain.name)) : null, source: node,
    answer: `${lead}. ${status === "pending" ? "It is waiting to be put in a block" : `It ${status === "confirmed" ? "succeeded" : "failed"} in block ${block}`} on ${chain.name}: ${tx.from} sent ${value} ${chain.coin} to ${to ?? "a new contract"}.`,
  };
}

export async function gasPrice({ chain: rawChain }) {
  const chain = parseChain(rawChain);
  const { wei, block, node } = await read(chain, [["eth_gasPrice", []], LATEST], ([price, latest]) => ({ wei: toBig(price, chain.name), block: readBlock(latest, chain.name) }));
  const gwei = inUnits(wei, 9);
  const fee = inUnits(wei * 21_000n, 18);
  const rollup = [10, 8453, 42161].includes(chain.id) ? " Rollups add a small fee for posting data to Ethereum." : "";
  return {
    chain: chain.name, gas_price_gwei: Number(gwei), base_fee_gwei: block.baseFee === null ? null : Number(inUnits(block.baseFee, 9)), transfer_fee: Number(fee), transfer_fee_coin: chain.coin,
    block_number: block.number, as_of: block.time, source: node,
    answer: `${gwei} gwei. That is the gas price on ${chain.name} at block ${block.number}, ${block.time.slice(0, 16).replace("T", " ")} UTC. A plain transfer costs about ${fee} ${chain.coin}.${rollup}`,
  };
}

const GWEI = 9;
export async function validatorBalance({ validator_index: raw }) {
  const text = raw.replace(/^(?:validator )?(?:index )?#?/i, "").replace(/(?<=\d),(?=\d{3})/g, "");
  if (!/^\d{1,10}$/.test(text)) throw badInput("validator_index must be a whole number, for example 1000.");
  const index = String(Number(text));
  const { status, data } = await fetchJson(`https://${BEACON}/eth/v1/beacon/states/finalized/validators/${index}`, { name: "The Ethereum beacon node", hosts: [BEACON] });
  if (status === 404) throw notFound(`Ethereum has no validator with index ${index}.`);
  const found = data?.data;
  const validator = found?.validator;
  if (found?.index !== index || !/^\d+$/.test(validator?.effective_balance ?? "") || typeof found.status !== "string") throw unavailable("The Ethereum beacon node's answer has changed, so I can't read it safely.");
  const eth = inUnits(BigInt(validator.effective_balance), GWEI);
  const state = found.status.replaceAll("_", " ");
  return {
    validator_index: Number(index), effective_balance: Number(validator.effective_balance), unit: "gwei", effective_balance_eth: Number(eth), balance: Number(found.balance), status: found.status, slashed: validator.slashed === true,
    source: BEACON,
    answer: `${validator.effective_balance} gwei. Ethereum validator ${index} has an effective balance of ${eth} ETH. Its status is ${state} and it has ${validator.slashed ? "" : "not "}been slashed, at the latest finalized state.`,
  };
}
