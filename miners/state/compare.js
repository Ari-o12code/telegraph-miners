import { badInput, unavailable } from "../../lib/errors.js";
import { findWallet, hasGoodChecksum } from "../chain/address.js";
import { CHAINS } from "../chain/chains.js";
import { keccak256 } from "../chain/keccak.js";
import { readSymbol } from "../chain/reads.js";
import { inUnits, race, read } from "../chain/rpc.js";
import { known, mixer } from "../risk/places.js";
import { general, stateAdvice } from "./advice.js";
import { aboutBlocks, compareBlocks } from "./blocks.js";
import { backing, reconcile } from "./figures.js";
import { pins } from "./heights.js";
import { NAMED } from "./named.js";
import { comparePinned, wantsPinned } from "./pinned.js";

const MAIN = ["ethereum", "base", "arbitrum", "optimism", "polygon", "bsc", "avalanche", "gnosis"];
const SAID = NAMED;
const OUT = /\b(solana|tron|bitcoin|linea|scroll|zksync|blast|mantle|celo|fantom|sonic|near|aptos|sui|cosmos|unichain|berachain|monad|starknet)\b/gi;
const ADDRESS = /(?<![0-9a-zA-Z])0x[0-9a-f]{40}(?![0-9a-zA-Z])/i;
const HASH = /(?<![0-9a-zA-Z])0x[0-9a-f]{64}(?![0-9a-zA-Z])/i;
const NAME = /(?<![\w.])(?:[a-z0-9-]+\.)+eth(?![\w.])/i;
const EMPTY = /^0x0*$/;
const big = (hex) => (/^0x[0-9a-f]+$/i.test(hex ?? "") ? BigInt(hex) : 0n);
const list = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const comma = (text) => { const value = Number(text); return value === 0 ? "0" : value < 1 ? String(Number(value.toPrecision(4))) : value.toLocaleString("en-US", { maximumFractionDigits: value < 10_000 ? 4 : 0 }); };
const print = (code) => [...keccak256(Uint8Array.from((code.slice(2).match(/../g) ?? []), (byte) => parseInt(byte, 16)))].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 12);

export function chainsIn(text) {
  const found = SAID.filter(([, pattern]) => pattern.test(text)).map(([key]) => key);
  const numbers = /^[\s\d,;/&]+(?:and[\s\d]+)?$/.test(text) ? [text] : [...text.matchAll(/\b(?:chain ?ids?|eip155)\b\s*:?\s*((?:\d+[\s,;/&]*(?:and\s+)?)+)/gi)].map(([, run]) => run);
  const ids = numbers.flatMap((run) => run.match(/\d+/g) ?? []).map((id) => Object.keys(CHAINS).find((key) => CHAINS[key].id === Number(id))).filter(Boolean);
  return [...new Set([...found, ...ids])];
}

// EIP-1967 and older slots that hold the address of a proxy's code.
const SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const ZOS = "0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3";

async function lookAt(key, address) {
  const chain = CHAINS[key];
  const first = await read(chain, [["eth_getCode", [address, "latest"]], ["eth_getTransactionCount", [address, "latest"]], ["eth_getBalance", [address, "latest"]]], ([code, sent, balance]) => { if (typeof code !== "string" || typeof balance !== "string") throw unavailable("missing"); return { code, sent: Number(big(sent)), balance: inUnits(big(balance), 18) }; });
  const delegated = first.code.startsWith("0xef0100");
  const contract = first.code.length > 2 && !delegated;
  const row = { key, chain: chain.name, coin: chain.coin, contract, delegated, sent: first.sent, balance: first.balance, size: contract ? (first.code.length - 2) / 2 : 0, print: contract ? print(first.code) : null, code: contract ? first.code : null };
  if (!contract) return row;
  const call = (data) => ["eth_call", [{ to: address, data }, "latest"]];
  // Each call goes alone, since a contract without that function fails its whole batch.
  const one = (request) => race(chain, [request], ([word]) => ({ word })).then(({ word }) => word).catch(() => null);
  const [symbol, decimals, supply, owner, slot, older] = await Promise.all([one(call("0x95d89b41")), one(call("0x313ce567")), one(call("0x18160ddd")), one(call("0x8da5cb5b")), one(["eth_getStorageAt", [address, SLOT, "latest"]]), one(["eth_getStorageAt", [address, ZOS, "latest"]])]);
  const places = big(decimals);
  const logic = [slot, older].find((word) => word && !EMPTY.test(word));
  return { ...row, symbol: symbol ? readSymbol(symbol) : null, decimals: decimals && decimals !== "0x" && places < 40n ? Number(places) : null, supply: supply && supply.length === 66 && decimals && decimals !== "0x" ? inUnits(big(supply), Math.min(Number(places), 36)) : null, owner: owner?.length === 66 && !EMPTY.test(owner) ? `0x${owner.slice(26).toLowerCase()}` : null, logic: logic ? `0x${logic.slice(-40).toLowerCase()}` : null };
}

// The bytes that differ between two deployments of the same length, or null when the lengths differ.
export function bytesApart(a, b) {
  if (a.length !== b.length) return null;
  let count = 0;
  for (let i = 2; i < a.length; i += 2) if (a.slice(i, i + 2) !== b.slice(i, i + 2)) count += 1;
  return count;
}
const each = (rows, field) => rows.map((row) => `${row[field]} on ${row.chain}`).join(", ");
const alike = (rows, field) => new Set(rows.map((row) => row[field])).size <= 1;

function yes(text, consistent) {
  const asked = text.match(/[^.!?\n]*\?/g)?.at(-1) ?? "";
  if (consistent === null) return "";
  if (!asked) return consistent ? "Consistent. " : "Not consistent. ";
  // "More on A or on B?" is answered with a name, not a yes.
  if (/\b(?:more|larger|bigger|higher|greater|less|fewer|lower|smaller)\b[^?]*\bor\b/i.test(asked)) return "";
  if (!/^\W*(?:is|are|does|do|did|has|have|was|were|can|true|correct|right|real)\b|,\s*(?:is|are|does|do)\b/i.test(asked)) return "";
  const against = /\b(?:differ\w*|inconsisten\w*|mismatch\w*|diverg\w*|out of sync|drift\w*)\b/i.test(asked);
  return consistent !== against ? "Yes. " : "No. ";
}

function describe(address, rows, failed, text) {
  const live = rows.filter(({ contract }) => contract);
  const bare = rows.filter(({ contract }) => !contract);
  const unread = failed.length ? ` ${list(failed)} couldn't be read just now.` : "";
  const title = known(address) ?? mixer(address);
  const who = title ? `${address} (${title})` : address;
  if (!live.length) {
    const used = rows.filter(({ sent }) => sent > 0);
    const holds = rows.filter(({ balance }) => Number(balance) > 0);
    const asksCode = /\b(?:contract|deploy\w*|bytecode|code|factory|router|vault|pool|protocol)\b/i.test(text);
    return {
      status: used.length || holds.length ? "wallet" : "unused", consistent: asksCode ? false : /\bbalances?\b/i.test(text) ? alike(rows, "balance") : /\bnonces?\b|\btransaction counts?\b/i.test(text) ? alike(rows, "sent") : true,
      summary: `${asksCode ? `No contract is deployed at ${who} on ${list(rows.map(({ chain }) => chain))}. It is` : `${who} is`} an ordinary wallet address${used.length || holds.length ? "" : " that has never been used there"}, the same account on each chain because they share one key format, though each chain keeps its own balance and count. ${rows.map(({ chain, sent, balance, coin }) => `${chain}: ${sent} sent, ${comma(balance)} ${coin}`).join("; ")}.${unread}`,
    };
  }
  const exact = alike(live, "print");
  const apart = exact ? 0 : Math.max(...live.map((row) => bytesApart(live[0].code, row.code) ?? Infinity));
  // Values fixed at deployment, such as a chain ID, sit inside the code of one and the same contract.
  const settings = !exact && apart <= Math.max(64, live[0].size * 0.04);
  const code = exact || settings;
  const facts = [];
  const symbols = live.filter(({ symbol }) => symbol);
  const logics = live.filter(({ logic }) => logic);
  if (symbols.length) facts.push(alike(symbols, "symbol") ? `the token symbol is ${symbols[0].symbol} on ${symbols.length > 1 ? "each" : symbols[0].chain}` : `the token symbol differs: ${each(symbols, "symbol")}`);
  const places = live.filter(({ decimals }) => decimals !== null && decimals !== undefined);
  if (places.length > 1) facts.push(alike(places, "decimals") ? `decimals are ${places[0].decimals} on each` : `decimals differ: ${each(places, "decimals")}`);
  const owners = live.filter(({ owner }) => owner);
  if (owners.length > 1) facts.push(alike(owners, "owner") ? "the owner is the same" : `the owner differs: ${each(owners, "owner")}`);
  if (logics.length > 1) facts.push(alike(logics, "logic") ? "the proxies point to the same code address" : `it is a proxy whose code address differs: ${each(logics, "logic")}`);
  const supplies = live.filter(({ supply }) => supply !== null && supply !== undefined);
  if (supplies.length) facts.push(`the supply is ${supplies.map(({ supply, chain }) => `${comma(supply)} on ${chain}`).join(", ")}${supplies.length > 1 ? ", which is counted per chain and needn't match" : ""}`);
  const everywhere = bare.length === 0;
  const consistent = everywhere && code && (symbols.length < 2 || alike(symbols, "symbol")) && (places.length < 2 || alike(places, "decimals")) && (logics.length < 2 || alike(logics, "logic"));
  const lead = !everywhere ? `${who} is a contract on ${list(live.map(({ chain }) => chain))}, but there is no contract at that address on ${list(bare.map(({ chain }) => chain))}.` : rows.length === 1 ? `${who} is a contract on ${rows[0].chain}, with ${rows[0].size} bytes of code.` : settings ? `The same contract is deployed at ${who} on ${list(live.map(({ chain }) => chain))}: the code matches except for ${apart} of its ${live[0].size.toLocaleString("en-US")} bytes, which is what settings fixed at deployment, such as the chain ID, look like.` : code ? `The same code is deployed at ${who} on ${list(live.map(({ chain }) => chain))}.` : `${who} holds a contract on ${list(live.map(({ chain }) => chain))}, but the deployed code isn't identical (${live.map(({ size, chain }) => `${size.toLocaleString("en-US")} bytes on ${chain}`).join(", ")}).`;
  const why = everywhere && !code && live.length > 1 ? " Settings fixed at deployment, such as a chain ID or a wrapped coin's address, are one common reason for that, so compare the verified sources before you call it a different contract." : "";
  return { status: everywhere ? (exact ? "deployed_identically" : code ? "same_contract" : "deployed_differently") : "partly_deployed", consistent, summary: `${lead}${code || !everywhere ? "" : why}${!everywhere && live.length > 1 ? ` Where it exists, the code is ${exact ? "identical" : code ? "the same apart from deployment settings" : "not identical"}.` : ""}${facts.length ? ` Beyond the code, ${facts.join("; ")}.` : ""}${unread}` };
}

// Where a transaction hash exists, among the chains asked about.
async function place(hash, keys, text) {
  const looks = await Promise.all(keys.map((key) => race(CHAINS[key], [["eth_getTransactionReceipt", [hash]], ["eth_blockNumber", []]], ([receipt, height]) => ({ receipt, height: Number(big(height)) })).then(({ receipt, height }) => ({ key, chain: CHAINS[key].name, receipt, height })).catch(() => ({ key, chain: CHAINS[key].name, failed: true }))));
  const found = looks.filter(({ receipt }) => receipt);
  const read = looks.filter(({ failed }) => !failed);
  if (!read.length) throw unavailable("The nodes could not answer just now. Try again shortly.");
  const where = found.map(({ chain, receipt, height }) => `${receipt.status === "0x0" ? "failed" : "succeeded"} on ${chain} in block ${Number(big(receipt.blockNumber))}, with ${Math.max(1, height - Number(big(receipt.blockNumber)) + 1).toLocaleString("en-US")} confirmations`);
  const missing = read.filter(({ receipt }) => !receipt).map(({ chain }) => chain);
  const summary = found.length ? `The transaction ${where.join("; ")}.${missing.length ? ` ${list(missing)} ${missing.length === 1 ? "has" : "have"} no transaction with that hash, which is normal: a bridge transfer has a different hash on each side. Find the destination hash through the bridge's own message ID, then check that it succeeded too.` : ""}` : `No transaction with that hash exists on ${list(missing)}, so nothing is confirmed there.`;
  return { address: null, status: found.length ? "found" : "not_found", chains: read.map(({ chain }) => chain), consistent: found.length === read.length, summary, answer: `${yes(text, found.length === read.length)}${summary}` };
}

// Questions on blocks, on state at a given block, on a bridge's backing or on figures sent along.
async function readings(text, asked, found, hash) {
  if (general(text) && !Object.keys(found).length && !ADDRESS.test(text) && !/\b(?:latest|current|now|today|right now|finali[sz]ed)\b/i.test(text)) return null;
  const backed = asked.length ? await backing(text, asked) : null;
  if (backed) return backed;
  const keys = asked.length ? asked : ["ethereum", "base", "arbitrum"];
  if (aboutBlocks(text, found) && !(hash && /\b(?:tx|txn|transaction)\b/i.test(text))) return compareBlocks(text, keys);
  if (hash) return null;
  const symbols = [...new Set(Object.values(CHAINS).flatMap(({ tokens }) => Object.keys(tokens)))].filter((one) => new RegExp(`\\b${one}\\b`, "i").test(text));
  if (wantsPinned(text, found)) { const pinned = await comparePinned(text, keys, symbols); if (pinned) return pinned; }
  return reconcile(text, asked);
}

export async function compareState({ reference, chains = "", question = "" }) {
  const text = [question, reference, chains].filter((part, i, all) => part && !all.slice(0, i).some((before) => before?.includes(part))).join("\n");
  const asked = chainsIn(chains).length ? chainsIn(chains) : chainsIn(text.replace(ADDRESS, " ").replace(HASH, " "));
  const outside = [...new Set([...text.matchAll(OUT)].map(([name]) => name[0].toUpperCase() + name.slice(1).toLowerCase()))];
  const skipped = outside.length ? ` I read EVM chains only, so ${list(outside)} ${outside.length === 1 ? "isn't" : "aren't"} covered.` : "";
  const hash = text.match(HASH)?.[0].toLowerCase();
  const keys = asked.length ? asked : MAIN;
  const all = [...new Set([...asked, ...chainsIn(text.replace(ADDRESS, " ").replace(HASH, " "))])];
  const special = await readings(text, all, pins(text, all), hash);
  if (special) return { address: null, chains: (all.length ? all : MAIN).map((key) => CHAINS[key].name), checked_at: new Date().toISOString(), ...special, answer: `${special.plain ? "" : yes(text, special.consistent)}${special.summary}${skipped}` };
  if (hash) { const found = await place(hash, asked.length ? asked : MAIN, text); return { ...found, answer: `${found.answer}${skipped}` }; }
  let address = text.match(ADDRESS)?.[0] ?? null;
  const name = address ? null : text.match(NAME)?.[0] ?? null;
  if (name) address = (await findWallet(name)).address;
  const symbol = address ? null : [...new Set(Object.values(CHAINS).flatMap(({ tokens }) => Object.keys(tokens)))].find((one) => new RegExp(`\\b${one}\\b`, "i").test(text));
  const advice = !address && !asked.length && general(question || reference) ? stateAdvice(text) : null;
  if (advice) return { answer: advice };
  if (symbol) return tokenAcross(symbol, asked, text, skipped);
  if (!address) {
    const known = stateAdvice(text);
    if (known) return { answer: known };
    if (/\?|\b(?:how|what|why|explain)\b/i.test(text) && (asked.length || /\b(?:chains?|contract|token|state|block)\b/i.test(text))) return { answer: stateAdvice("across chains") };
    throw badInput("Send a contract or wallet address, a token such as USDC, or a transaction hash, with the chains to compare.");
  }
  const mistyped = !hasGoodChecksum(address);
  const looks = await Promise.allSettled(keys.map((key) => lookAt(key, address.toLowerCase())));
  const rows = looks.filter(({ status }) => status === "fulfilled").map(({ value }) => value);
  if (!rows.length) throw unavailable("The nodes could not answer just now. Try again shortly.");
  const failed = keys.filter((_, i) => looks[i].status !== "fulfilled").map((key) => CHAINS[key].name);
  const { status, consistent, summary } = describe(address, rows, failed, text);
  return {
    address, status, chains: rows.map(({ chain }) => chain), consistent, states: rows.map(({ chain, contract, size, print: code, symbol: ticker, sent, balance, coin }) => (contract ? `${chain}: contract, ${size} bytes, code ${code}${ticker ? `, ${ticker}` : ""}` : `${chain}: no contract, ${sent} sent, ${comma(balance)} ${coin}`)), checked_at: new Date().toISOString(), summary,
    answer: `${rows.length > 1 || /\?/.test(text) ? yes(text, consistent) : ""}${name ? `${name} is ${address}. ` : ""}${summary}${mistyped ? " The address fails its checksum, so check that it isn't mistyped." : ""}${skipped}`,
  };
}

// A token by name: its contract and supply on each chain that is asked about.
async function tokenAcross(symbol, asked, text, skipped) {
  const keys = (asked.length ? asked : MAIN).filter((key) => CHAINS[key]);
  const have = keys.filter((key) => CHAINS[key].tokens[symbol]);
  const lack = keys.filter((key) => !CHAINS[key].tokens[symbol]).map((key) => CHAINS[key].name);
  const rows = (await Promise.all(have.map(async (key) => {
    const address = CHAINS[key].tokens[symbol];
    return lookAt(key, address).then((row) => ({ ...row, address })).catch(() => null);
  }))).filter(Boolean);
  if (!rows.length) return { address: null, status: "not_known", chains: keys.map((key) => CHAINS[key].name), consistent: null, answer: `I have no checked ${symbol} contract on ${list(lack)}. Send the contract address and I'll compare it across chains.${skipped}` };
  const places = alike(rows.filter(({ decimals }) => decimals !== null), "decimals");
  const one = alike(rows, "address");
  const summary = `${symbol} ${one && rows.length > 1 ? `has the same address on ${list(rows.map(({ chain }) => chain))}` : rows.length > 1 ? "has a different contract address on each chain, which is normal for a token issued natively on each" : `is on ${rows[0].chain}`}: ${rows.map(({ chain, address, supply }) => `${address} on ${chain}${supply ? ` with a supply of ${comma(supply)}` : ""}`).join("; ")}. ${rows.length > 1 ? places ? `Decimals match, at ${rows[0].decimals}.` : `Decimals differ: ${each(rows, "decimals")}, so convert amounts before comparing.` : `It has ${rows[0].decimals} decimals.`}${lack.length ? ` I have no checked contract for it on ${list(lack)}.` : ""}`;
  const same = /\bsame (?:contract )?address\b/i.test(text) ? one : places && lack.length === 0;
  const less = /\b(?:less|fewer|lower|smaller|smallest|least)\b/i.test(text);
  const ranked = /\b(?:more|most|larger|largest|bigger|biggest|higher|highest|greater|less|fewer|lower|smaller|smallest|least)\b/i.test(text) && /\bsuppl|\bcirculat|\bissued\b|\bminted\b/i.test(text) ? rows.filter(({ supply }) => supply).sort((a, b) => Number(b.supply) - Number(a.supply)) : [];
  const pick = ranked.length > 1 ? `${(less ? ranked.at(-1) : ranked[0]).chain} has the ${less ? "smaller" : "larger"} ${symbol} supply: ${ranked.map(({ chain, supply }) => `${comma(supply)} on ${chain}`).join(" against ")}. ` : "";
  return { address: rows[0].address, status: one ? "same_address" : "separate_contracts", chains: rows.map(({ chain }) => chain), consistent: rows.length > 1 ? same : null, states: rows.map(({ chain, address, supply, decimals }) => `${chain}: ${address}, ${decimals} decimals, supply ${supply}`), checked_at: new Date().toISOString(), summary, answer: `${pick}${yes(text, rows.length > 1 ? same : null)}${summary}${skipped}` };
}
