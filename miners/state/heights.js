import { CHAINS } from "../chain/chains.js";
import { NAMED } from "./named.js";

const NUMBER = /\d{1,3}(?:[,_]\d{3})+(?!\d)|\d+/g;
export const whole = (text) => Number(text.replace(/[,_\s]/g, ""));

// Every chain name in the text with its place, longest first where two overlap.
export function mentions(text) {
  const found = NAMED.flatMap(([key, pattern]) => [...text.matchAll(new RegExp(pattern.source, "gi"))].map((match) => ({ key, from: match.index, to: match.index + match[0].length })));
  return found.sort((a, b) => a.from - b.from || b.to - a.to).filter(({ from }, i, all) => !all.slice(0, i).some((other) => from < other.to));
}

// The values a caller gives for a block: ts=..., tx=..., gasUsed=used/limit, baseFee=...
const FIELDS = {
  time: /\b(?:ts|timestamp|time)\s*(?:=|:|is|of)?\s*(\d{9,10})\b/i,
  txs: /\b(?:tx(?:s|ns?|_?count)?|transactions)\s*(?:=|:|is|of)\s*(\d[\d,]*)|\b(\d[\d,]*) (?:txs?|txns?|transactions)\b/i,
  gasUsed: /\bgas ?_?used\s*(?:=|:|is|of)?\s*(\d[\d,]*)|\b(\d[\d,]*) gas\b/i,
  gasLimit: /\bgas ?_?used\s*(?:=|:)?\s*\d[\d,]*\s*\/\s*(\d[\d,]*)|\bgas ?_?limit\s*(?:=|:|is|of)?\s*(\d[\d,]*)/i,
  baseFee: /\bbase ?_?fee(?:PerGas| per gas)?\s*(?:=|:|is|of)?\s*(\d[\d,.]*)\s*(wei|gwei)?/i,
  hash: /\b(0x[0-9a-f]{64})\b/i,
};
export function givenFields(part) {
  const got = {};
  for (const [name, pattern] of Object.entries(FIELDS)) {
    const match = part.match(pattern);
    if (!match) continue;
    if (name === "hash") got.hash = match[1].toLowerCase();
    else if (name === "baseFee") got.baseFee = Number(match[1].replaceAll(",", "")) * (/gwei/i.test(match[2] ?? "") || /\./.test(match[1]) ? 1e9 : 1);
    else got[name] = whole(match[1] ?? match[2]);
  }
  return got;
}

const NOT_HEIGHT = /(?:\b(?:ts|timestamp|time|tx|txs|txns?|gas ?_?used|gas ?_?limit|base ?_?fee|chain ?ids?|eip155|slot|nonce|epoch|usdc|usdt|dai|erc)\s*(?:=|:|is|of|-)?\s*|[/$.=x]|\d[,.])$/i;
const NOT_AFTER = /^(?:\.\d|\s*(?:wei|gwei|eth|usd[ct]?|dai|%|percent|txs?|txns?|transactions|gas|bytes|seconds?|minutes?|hours?|days?|confirmations?|blocks\b|decimals|tokens?|units|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)))/i;

// Block numbers in the text, each tied to the chain it belongs to.
export function pins(text, keys) {
  const clean = text.replace(/0x[0-9a-f]+/gi, (hit) => "~".repeat(hit.length));
  const named = mentions(clean);
  const numbers = [...clean.matchAll(NUMBER)].map((match) => ({ value: whole(match[0]), from: match.index, to: match.index + match[0].length }))
    .filter(({ value, from, to }) => {
      const before = clean.slice(Math.max(0, from - 16), from);
      const said = /(?:\bblocks?(?: ?(?:number|height|no\.?|n))?\s*(?:=|:|is|of|at)?\s*#?|\bheights?\s*(?:=|:|is|of)?\s*#?|[#@]\s?)$/i.test(before);
      return (said || value >= 100_000) && value < 5e9 && !(NOT_HEIGHT.test(before) && !said) && !NOT_AFTER.test(clean.slice(to, to + 16)) && !(value >= 1_400_000_000 && value < 2_000_000_000 && !said);
    });
  const found = {};
  const loose = [];
  for (const { value, from, to } of numbers) {
    const after = clean.slice(to).match(/^\s*(?:\)|,)?\s*(?:on|of|in|for|from)\s+(?:the\s+)?/i);
    const next = after && named.find((one) => one.from === to + after[0].length);
    const last = named.filter((one) => one.to <= from && !/[.?!;]\s/.test(clean.slice(one.to, from))).at(-1);
    const key = next?.key ?? last?.key ?? named.find((one) => one.from >= to && one.from - to < 14 && !/[.?!;,]/.test(clean.slice(to, one.from)))?.key;
    if (key && found[key] === undefined) found[key] = value;
    else if (!key || found[key] !== value) loose.push(value);
  }
  // Numbers with no chain next to them go to the chains that have none, in order.
  const open = keys.filter((key) => found[key] === undefined);
  const spare = [...new Set(loose)].filter((value) => !Object.values(found).includes(value));
  if (open.length && spare.length === 1 && /\b(?:both|each|every|all|same)\b/i.test(clean) && !Object.keys(found).length) for (const key of open) found[key] = spare[0];
  else open.forEach((key, i) => { if (spare[i] !== undefined) found[key] = spare[i]; });
  return found;
}

// What the caller says about each chain's block, from the words between one chain name and the next.
export function handed(text, keys) {
  const named = mentions(text).filter(({ key }) => keys.includes(key));
  const parts = {};
  named.forEach(({ key, to }, i) => { parts[key] = `${parts[key] ?? ""} ${text.slice(to, named[i + 1]?.from ?? text.length)}`; });
  return Object.fromEntries(Object.entries(parts).map(([key, part]) => [key, givenFields(part)]).filter(([, fields]) => Object.keys(fields).length > 0));
}

export const nameOf = (key) => CHAINS[key].name;
