import { badInput } from "../../lib/errors.js";
import { CHAINS } from "../chain/chains.js";
import { keccak256 } from "../chain/keccak.js";
import { inUnits } from "../chain/rpc.js";
import { readSymbol } from "../chain/reads.js";
import { nameOf, pins } from "./heights.js";
import { big, blockAt, hex, readOld, readOnce } from "./nodes.js";
import { tokensOn } from "./tokens.js";

const ADDRESS = /(?<![0-9a-zA-Z])0x[0-9a-f]{40}(?![0-9a-zA-Z])/gi;
const stamp = (time) => `${new Date(time * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;
const count = (value) => value.toLocaleString("en-US");
const comma = (text) => { const [whole, part] = String(text).split("."); return `${BigInt(whole).toLocaleString("en-US")}${part ? `.${part}` : ""}`; };
const pad = (value) => BigInt(value).toString(16).padStart(64, "0");
const selector = (name) => [...keccak256(new TextEncoder().encode(name))].slice(0, 4).map((byte) => byte.toString(16).padStart(2, "0")).join("");

// Functions written as name(arguments), such as owner() or balanceOf(0x...).
const SKIP = /^(?:block|chain|mainnet|address|token|number|hash|timestamp|keccak256|eth_\w+)$/i;
export function calledFunctions(text) {
  return [...text.matchAll(/\b([a-z_]\w{1,40})\(([^()]{0,300})\)/gi)].filter(([, name]) => !SKIP.test(name)).map(([, name, inside]) => {
    const values = inside.split(",").map((part) => part.trim()).filter(Boolean);
    if (values.every((value) => /^(?:address|uint(?:8|16|32|64|128|256)?|bytes32|bool)(?: \w+)?$/i.test(value)) && values.length) return { name, types: values.map((value) => value.split(" ")[0].replace(/^uint$/, "uint256")), values: null };
    const types = values.map((value) => (/^0x[0-9a-f]{40}$/i.test(value) ? "address" : /^0x[0-9a-f]{64}$/i.test(value) ? "bytes32" : /^\d+$/.test(value) ? "uint256" : null));
    return types.includes(null) ? null : { name, types, values };
  }).filter(Boolean);
}

export const wantsPinned = (text, found) => (Object.keys(found).length > 0 && /\b(?:balances?|holds?|held|supply|supplies|nonce|slot|storage|code|contract|deployed|usd[ct]|dai|weth|wbtc|tokens?|state)\b|\w\(/i.test(text)) || calledFunctions(text).length > 0 || /\b(?:storage )?slot\s*(?:#\s*)?(?:0x[0-9a-f]+|\d+)/i.test(text) || (/\b(?:balances?|holds?|held|nonces?|how (?:much|many))\b/i.test(text) && (text.match(ADDRESS) ?? []).length > 0);

const word = (raw) => {
  if (!raw || raw === "0x") return null;
  if (raw.length === 66) {
    if (/^0x0{24}[0-9a-f]{40}$/i.test(raw) && !/^0x0{40}/.test(raw)) return `0x${raw.slice(26).toLowerCase()}`;
    return BigInt(raw).toString();
  }
  const text = readSymbol(raw);
  if (text) return text;
  const size = big(`0x${raw.slice(66, 130)}`);
  if (big(raw.slice(0, 66)) === 32n && size > 0n && size < 500n && raw.length === 130 + Number(size) * 64) {
    const items = raw.slice(130).match(/.{64}/g).map((one) => word(`0x${one}`));
    return `a list of ${items.length}: ${items.slice(0, 6).join(", ")}${items.length > 6 ? " and more" : ""}`;
  }
  return raw.length > 200 ? `${(raw.length - 2) / 2} bytes of data starting ${raw.slice(0, 74)}` : raw;
};

// One chain's reading of whatever the question names, at the pinned block or the latest.
async function look(key, height, { addresses, symbols, text, functions }) {
  const chain = CHAINS[key];
  const block = await blockAt(key, height ?? "latest");
  if (block.missing) return { key, missing: block.latest, height };
  const at = hex(block.number);
  const ask = height === undefined ? readOnce : readOld;
  const one = (request, wanted) => ask(key, [request], ([answer]) => wanted(answer)).catch(() => null);
  const call = (to, data) => one(["eth_call", [{ to, data: `0x${data}` }, at]], (answer) => (typeof answer === "string" ? answer : null));
  const metaOf = async (to) => { const [decimals, symbol] = await Promise.all([call(to, "313ce567"), call(to, "95d89b41")]); return decimals && decimals !== "0x" && big(decimals) <= 36n ? { address: to, decimals: Number(big(decimals)), symbol: readSymbol(symbol) ?? "tokens" } : null; };
  const metas = await Promise.all(addresses.map(metaOf));
  const said = [];
  const values = {};
  const slot = text.match(/\bslot\s*(?:#\s*)?(0x[0-9a-f]+|\d+)/i)?.[1];
  const holders = addresses.filter((_, i) => !metas[i]);
  const tokens = [...metas.filter(Boolean), ...await Promise.all(symbols.filter((symbol) => tokensOn(key)[symbol]).map((symbol) => metaOf(tokensOn(key)[symbol])))].filter(Boolean);
  if (slot !== undefined && addresses.length) {
    const held = await one(["eth_getStorageAt", [addresses[0], hex(BigInt(slot)), at]], (answer) => (typeof answer === "string" ? answer : null));
    if (held !== null) { said.push(`slot ${slot} holds ${held}${big(held) > 0n && big(held) < 10n ** 30n ? ` (${comma(big(held))})` : ""}`); values.slot = held; }
  }
  const targets = tokens.length ? tokens.map(({ address }) => address) : addresses;
  for (const { name, types, values: inputs } of functions) {
    const filled = inputs ?? (types.length === 1 && types[0] === "address" && holders[0] ? [holders[0]] : null);
    if (!filled || !targets.length) continue;
    // A contract that is itself an argument isn't the one being called.
    const to = targets.find((address) => !filled.some((value) => value.toLowerCase() === address.toLowerCase())) ?? targets[0];
    const answer = await call(to, `${selector(`${name}(${types.join(",")})`)}${filled.map(pad).join("")}`);
    const value = word(answer);
    const meta = tokens.find(({ address }) => address === to);
    const amount = value !== null && /^\d+$/.test(value) && meta && /balance|supply|allowance/i.test(name);
    said.push(value === null ? `${name}() gave no answer` : `${name}(${inputs ? inputs.join(", ") : filled.join(", ")}) returns ${/^\d+$/.test(value) ? comma(value) : value}${amount ? `, which is ${comma(inUnits(BigInt(value), meta.decimals))} ${meta.symbol}` : ""}`);
    if (value !== null) values[name] = value;
  }
  const wantsSupply = /\bsuppl(?:y|ies)\b/i.test(text) && !functions.some(({ name }) => name === "totalSupply");
  if (wantsSupply) for (const { address, symbol, decimals } of tokens) { const raw = await call(address, "18160ddd"); if (raw && raw !== "0x") { said.push(`the ${symbol} supply was ${comma(inUnits(big(raw), decimals))} (raw value ${big(raw)})`); values[`${symbol} supply`] = inUnits(big(raw), decimals); } }
  if (!functions.length && slot === undefined) for (const holder of holders) {
    const who = holders.length > 1 ? holder : "the address";
    if (tokens.length) for (const { address, symbol, decimals } of tokens) { const raw = await call(address, `70a08231${pad(holder)}`); if (raw && raw !== "0x") { said.push(`${who} held ${comma(inUnits(big(raw), decimals))} ${symbol} (raw value ${big(raw)})`); values[holders.length > 1 ? `${symbol} of ${holder}` : `${symbol} balance`] = inUnits(big(raw), decimals); } }
    if (!tokens.length || /\bnonces?\b|\btransaction counts?\b|\b(?:native|eth|ether|pol|bnb) balance/i.test(text)) {
      const [balance, sent, code] = await Promise.all([one(["eth_getBalance", [holder, at]], (answer) => answer ?? null), one(["eth_getTransactionCount", [holder, at]], (answer) => answer ?? null), one(["eth_getCode", [holder, at]], (answer) => (typeof answer === "string" ? answer : null))]);
      if (balance !== null) { said.push(`${who} held ${comma(inUnits(big(balance), 18))} ${chain.coin} (${big(balance)} wei)${sent === null ? "" : `, with a transaction count of ${count(Number(big(sent)))}`}${code === null ? "" : /^0xef0100/i.test(code) ? `, and delegates its code to 0x${code.slice(8)}` : code.length > 2 ? `, and has ${count((code.length - 2) / 2)} bytes of contract code` : ", and has no contract code"}`); values.balance = inUnits(big(balance), 18); if (sent !== null) values.nonce = String(Number(big(sent))); values.code = String((code?.length ?? 2) > 2); }
    }
  }
  if (!said.length) for (const { address, symbol, decimals } of tokens) { const raw = await call(address, "18160ddd"); said.push(`${address} is ${symbol} with ${decimals} decimals${raw && raw !== "0x" ? ` and a supply of ${comma(inUnits(big(raw), decimals))}` : ""}`); values.decimals = String(decimals); values.symbol = symbol; }
  return { key, block, said, values };
}

const compared = (rows, name) => rows.map(({ values }) => values[name]).filter((value) => value !== undefined);

// "More on A or on B?" names the chain first.
function leader(text, read) {
  const asked = text.match(/\b(more|most|larger|bigger|higher|greater|less|fewer|lower|smaller)\b[^?]*\?/i);
  const names = [...new Set(read.flatMap(({ values }) => Object.keys(values)))].filter((name) => name !== "slot" && read.every(({ values }) => /^\d+(?:\.\d+)?$/.test(values[name] ?? "")));
  const name = /\btransactions?\b|\bnonce/i.test(asked?.[0] ?? "") ? "nonce" : names.find((one) => one !== "nonce");
  if (!asked || read.length < 2 || !names.includes(name)) return "";
  const rows = [...read].sort((a, b) => Number(b.values[name]) - Number(a.values[name]));
  if (rows[0].values[name] === rows[1].values[name]) return "They are level. ";
  return `${nameOf((/less|fewer|lower|smaller/i.test(asked[1]) ? rows.at(-1) : rows[0]).key)} has ${/less|fewer|lower|smaller/i.test(asked[1]) ? "less" : "more"}. `;
}

export async function comparePinned(text, keys, symbols) {
  const found = pins(text, keys);
  const addresses = [...new Set((text.match(ADDRESS) ?? []).map((address) => address.toLowerCase()))].slice(0, 5);
  const functions = calledFunctions(text);
  if (!addresses.length && !symbols.length) return null;
  const rows = await Promise.all(keys.map((key) => look(key, found[key], { addresses, symbols, text, functions }).catch(() => ({ key, failed: true }))));
  const read = rows.filter(({ said }) => said?.length);
  if (!read.length && rows.every(({ failed }) => failed)) return null;
  if (!read.length && !rows.some(({ missing }) => missing)) throw badInput("Name the contract or wallet address, the chains and what to read, such as a balance, a supply or a function.");
  const parts = rows.map((row) => (row.missing ? `${nameOf(row.key)} hasn't reached block ${count(row.height)}; its latest is ${count(row.missing)}` : row.said?.length ? `On ${nameOf(row.key)} at block ${count(row.block.number)} (${stamp(row.block.time)}), ${row.said.join("; ")}` : `${nameOf(row.key)} couldn't be read just now`));
  const names = [...new Set(read.flatMap(({ values }) => Object.keys(values)))];
  const same = names.every((name) => { const all = compared(read, name); return all.length < 2 || all.every((value) => value === all[0]); }) && read.length === rows.length;
  const notes = [];
  if (read.length > 1) for (const name of names) {
    const all = compared(read, name);
    if (all.length !== 2 || all[0] === all[1] || all.some((value) => !/^\d+(?:\.\d+)?$/.test(value)) || name === "slot") continue;
    const [a, b] = all.map(Number);
    notes.push(`${name === "nonce" ? "The transaction counts differ" : `The ${name.replace(/^(\w)/, (c) => c)} differs`} by ${comma(Number(Math.abs(a - b).toFixed(6)).toString().includes("e") ? "0" : String(Number(Math.abs(a - b).toFixed(6))))}, and ${nameOf(read[a > b ? 0 : 1].key)} has more`);
  }
  if (read.length > 1) notes.push(same ? "The values are the same on each chain" : "Each chain keeps its own balances and settings, so values like these needn't match");
  return { address: addresses[0] ?? null, status: rows.length === 1 ? "value_read" : same ? "values_match" : "values_differ", consistent: rows.length > 1 ? same : null, summary: `${leader(text, read)}${[...parts, ...notes].join(". ")}.`, states: read.map(({ key, block, values }) => `${nameOf(key)} block ${block.number}: ${Object.entries(values).map(([name, value]) => `${name} ${value}`).join(", ")}`) };
}
