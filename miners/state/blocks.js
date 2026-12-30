import { CHAINS } from "../chain/chains.js";
import { handed, mentions, nameOf, pins } from "./heights.js";
import { blockAt, blockNear, originOf } from "./nodes.js";

const STACK = ["base", "optimism"];
const LAYER2 = ["base", "optimism", "arbitrum"];
const count = (value) => (typeof value === "number" ? value.toLocaleString("en-US") : value);
const stamp = (time) => `${new Date(time * 1000).toISOString().slice(0, 19).replace("T", " ")} UTC`;
const list = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const gwei = (wei) => `${Number((wei / 1e9).toPrecision(4))} gwei`;
const span = (seconds) => { const s = Math.abs(seconds); return s < 120 ? `${s} second${s === 1 ? "" : "s"}` : s < 7200 ? `${Math.round(s / 60)} minutes` : s < 172_800 ? `${Number((s / 3600).toFixed(1))} hours` : `${count(Math.round(s / 86_400))} days`; };
const share = ({ gasUsed, gasLimit }) => (gasLimit > 1e14 ? `${count(gasUsed)} gas used, under a limit so high that it says nothing` : `${count(gasUsed)} of ${count(gasLimit)} gas used (${((gasUsed / gasLimit) * 100).toFixed(1)}%)`);
const line = (key, block) => `${nameOf(key)} block ${count(block.number)} is from ${stamp(block.time)}, with ${count(block.txs)} transactions, ${share(block)}${block.baseFee === null ? "" : ` and a base fee of ${gwei(block.baseFee)} (${count(block.baseFee)} wei)`}`;

const BLOCKY = /\bblocks?\b|\bhead\b|\bheights?\b|\bheaders?\b|\bbase ?fee\b|\bgas ?used\b|\btimestamps?\b|\bfinali[sz]|\bstate ?roots?\b|\bL1 origin\b|\bl1block\b/i;
const HOLDS = /\b(?:balances?|holds?|held|supply|supplies|decimals|symbol|owner|nonce|bytecode|code|contract|deployed|slot|storage|reserves?|allowance|usd[ct]|dai|weth|wbtc)\b|\b\w+\(/i;
export const asksOrigin = (text) => /\bL1 ?(?:block|number|hash|origin|reference|info)|\bl1block|\bl1 (?:number|block)|\bmainnet block (?:does|is)|\b(?:which|what) (?:ethereum|l1|mainnet)(?: mainnet)? block\b|\breferences?\b[^?.]*\b(?:ethereum|l1|mainnet)\b|0x4200000000000000000000000000000000000015/i.test(text);
export const aboutBlocks = (text, found) => BLOCKY.test(text) && (asksOrigin(text) || !HOLDS.test(text.replace(/\bstate ?roots?\b/gi, ""))) && (Object.keys(found).length > 0 || /\b(?:latest|current|head|finali[sz]ed|now|heights?|timestamps?|base ?fee|state ?roots?)\b/i.test(text));

// What an L2 block says about the Ethereum block that it was built on.
async function origins(keys, found, text) {
  const said = [];
  const results = [];
  for (const key of keys.filter((one) => LAYER2.includes(one))) {
    const block = await blockAt(key, found[key] ?? "latest");
    if (block.missing) { said.push(`${nameOf(key)} hasn't reached block ${count(found[key])} yet; its latest is ${count(block.latest)}.`); continue; }
    const origin = STACK.includes(key) ? await originOf(key, block) : { number: block.l1 };
    if (!origin) { said.push(`${nameOf(key)} block ${count(block.number)} (${stamp(block.time)}) holds no Ethereum block number, because it is from before the Bedrock upgrade at block 105,235,063 in June 2023.`); continue; }
    const real = await blockAt("ethereum", origin.number);
    const same = origin.hash ? origin.hash === real.hash : null;
    const age = block.time - real.time;
    said.push(`${nameOf(key)} block ${count(block.number)} (${stamp(block.time)}) refers to Ethereum block ${count(origin.number)}, which is from ${stamp(real.time)}, ${span(age)} ${age >= 0 ? "earlier" : "later"}.${origin.hash ? ` The hash it holds is ${origin.hash}, and ${same ? "it equals" : "it does not equal"} Ethereum's own hash for block ${count(origin.number)}${same ? "" : `, which is ${real.hash}`}.` : ""}`);
    results.push({ key, block, origin, real, same });
    const pinned = found.ethereum;
    if (pinned !== undefined && pinned !== origin.number) {
      const other = await blockAt("ethereum", pinned);
      if (!other.missing) said.push(`That isn't Ethereum block ${count(pinned)}, which is ${count(Math.abs(pinned - origin.number))} blocks ${pinned > origin.number ? "after" : "before"} it and is from ${stamp(other.time)}, ${span(other.time - block.time)} ${other.time >= block.time ? "after" : "before"} the ${nameOf(key)} block.${key === "arbitrum" && Math.abs(pinned - origin.number) < 100 ? " Arbitrum's number is its sequencer's own estimate and can trail Ethereum's head by a few blocks." : ""}`);
      results.at(-1).same = false;
    } else if (pinned !== undefined) { said.push(`So it agrees with Ethereum block ${count(pinned)}.`); results.at(-1).same = results.at(-1).same ?? true; }
  }
  if (!results.length) return said.length ? { consistent: null, summary: said.join(" ") } : null;
  const consistent = results.every(({ same }) => same !== false);
  return { consistent, status: consistent ? "l1_reference_matches" : "l1_reference_differs", summary: said.join(" "), states: results.map(({ key, block, origin }) => `${nameOf(key)} block ${block.number}: Ethereum block ${origin.number}${origin.hash ? ` ${origin.hash}` : ""}`), references: Object.fromEntries(results.map(({ key, origin }) => [key, origin.number])), text };
}

const LABEL = { time: "timestamp", txs: "transaction count", gasUsed: "gas used", gasLimit: "gas limit", baseFee: "base fee", hash: "hash" };
// The given values that the chain doesn't bear out, one by one.
function wrong(key, given, block) {
  return Object.entries(given).filter(([name, value]) => block[name] !== null && block[name] !== undefined && value !== block[name] && !(name === "gasLimit" && value > 1e14) && !(name === "baseFee" && Math.abs(value - block.baseFee) <= block.baseFee * 0.005)).map(([name, value]) => `${nameOf(key)} ${LABEL[name]} is ${count(block[name])}, not ${count(value)}${name === "baseFee" ? " wei" : ""}`);
}

// "Which is older" or "is A higher than B": the answer itself, in chain names.
const TESTS = [
  [/\b(?:older|earlier|before|first|preced\w*)\b/i, ({ block }) => -block.time, "is the older block"], [/\b(?:newer|later|more recent|after)\b/i, ({ block }) => block.time, "is the newer block"],
  [/\bbase ?fee\b/i, ({ block }) => block.baseFee ?? 0, "has the higher base fee"], [/\b(?:busier|busiest|more transactions|most transactions|transaction count)\b/i, ({ block }) => block.txs, "has more transactions"],
  [/\b(?:more gas|most gas|fuller|fullest|gas ?used|utili[sz]ation)\b/i, ({ block }) => (block.gasLimit > 1e14 ? 0 : block.gasUsed / block.gasLimit), "is fuller"], [/\b(?:higher|greater|bigger|larger)\b[^?]*\b(?:number|height)\b/i, ({ block }) => block.number, "has the higher block number"],
];
function ordered(text, rows) {
  const asked = text.match(/[^.!?\n]*\?/g)?.at(-1) ?? "";
  const test = TESTS.find(([pattern]) => pattern.test(asked));
  if (!test || rows.length < 2 || !/\b(?:which|older|newer|earlier|later|before|after|higher|lower|more|greater|busier|fuller|cheaper)\b/i.test(asked)) return null;
  const low = /\b(?:lower|cheaper|less|fewer)\b/i.test(asked);
  const top = pick(rows, (row) => (low ? -1 : 1) * test[1](row));
  const first = mentions(asked)[0]?.key;
  const lead = /^\W*(?:is|was|does|did|has)\b/i.test(asked) && first ? (first === top.key ? "Yes. " : "No. ") : "";
  return { lead, say: `${lead}${nameOf(top.key)} ${low ? test[2].replace(/higher/, "lower").replace("more", "fewer").replace("fuller", "less full") : test[2]}.` };
}

const pick = (rows, value) => rows.reduce((best, row) => (value(row) > value(best) ? row : best));

export async function compareBlocks(text, keys) {
  const found = pins(text, keys);
  if (asksOrigin(text) && keys.some((key) => LAYER2.includes(key))) { const answer = await origins(keys, found, text); if (answer) return answer; }
  const given = handed(text, keys);
  const tag = /\bfinali[sz]ed (?:block|head)|\blatest finali[sz]ed\b/i.test(text) ? "finalized" : "latest";
  // "At the same time" or "which block": match the other chains to the pinned one's moment.
  const matches = /\b(?:same (?:time|moment|instant)|correspond\w*|equivalent|closest|nearest|at that time|at the time)\b/i.test(text);
  const first = Object.keys(found)[0];
  const lead = matches && first ? await blockAt(first, found[first]) : null;
  const rows = (await Promise.all(keys.map(async (key) => {
    const block = lead && key !== first && found[key] === undefined ? await blockNear(key, lead.time) : key === first && lead ? lead : await blockAt(key, found[key] ?? tag);
    return { key, block };
  }))).filter(({ block }) => block);
  const missing = rows.filter(({ block }) => block.missing);
  const read = rows.filter(({ block }) => !block.missing);
  const gone = missing.map(({ key, block }) => `${nameOf(key)} hasn't reached block ${count(found[key])}; its latest is ${count(block.latest)}.`).join(" ");
  if (!read.length) return { consistent: false, status: "not_reached", summary: gone };
  const faults = read.flatMap(({ key, block }) => wrong(key, given[key] ?? {}, block));
  const checked = Object.keys(given).length > 0;
  const said = [];
  if (checked) said.push(faults.length ? `Not every value given matches the chain: ${faults.join("; ")}.` : `The values given match what the chains hold.`);
  said.push(`${read.map(({ key, block }) => line(key, block)).join(". ")}.`);
  if (read.length > 1) {
    const lately = ordered(text, read);
    if (lately) said.unshift(lately.say);
    const late = pick(read, ({ block }) => block.time);
    const early = pick(read, ({ block }) => -block.time);
    const gap = late.block.time - early.block.time;
    said.push(gap === 0 ? "They have the same timestamp." : `The ${nameOf(late.key)} block is ${span(gap)} later${gap < 60 ? ", so both show about the same moment" : ", so they don't show the same moment"}.`);
    const fees = read.filter(({ block }) => block.baseFee);
    if (fees.length > 1) { const top = pick(fees, ({ block }) => block.baseFee); const low = pick(fees, ({ block }) => -block.baseFee); if (top !== low && top.block.baseFee !== low.block.baseFee) said.push(`${nameOf(top.key)}'s base fee is ${Number((top.block.baseFee / low.block.baseFee).toPrecision(3))} times ${nameOf(low.key)}'s.`); }
    const busy = pick(read, ({ block }) => block.txs);
    if (read.some(({ block }) => block.txs !== busy.block.txs)) said.push(`${nameOf(busy.key)}'s block has the most transactions.`);
    if (/\bhash(?:es)?\b|\bstate ?roots?\b/i.test(text)) said.push(`Their hashes are ${read.map(({ key, block }) => `${block.hash} on ${nameOf(key)}`).join(" and ")}${/\bstate ?roots?\b/i.test(text) ? `; their state roots are ${read.map(({ key, block }) => `${block.root} on ${nameOf(key)}`).join(" and ")}` : ""}. They differ, as they always do between chains.`);
    said.push("Each chain numbers its own blocks, so compare them by time and not by height.");
  }
  if (read.length === 1 && /\bhash\b|\bstate ?root\b/i.test(text)) said.push(`Its hash is ${read[0].block.hash}${/\bstate ?root\b/i.test(text) ? `, and its state root is ${read[0].block.root}` : ""}.`);
  if (gone) said.push(gone);
  const gap = read.length > 1 ? Math.max(...read.map(({ block }) => block.time)) - Math.min(...read.map(({ block }) => block.time)) : 0;
  const same = /\bsame (?:state|root|hash|height|number)\b|\b(?:heights?|hash(?:es)?|roots?)\b[^?]*\b(?:match|agree|equal|identical)\b/i.test(text) ? read.every(({ block }) => (/\broots?\b/i.test(text) ? block.root === read[0].block.root : /\bhash/i.test(text) ? block.hash === read[0].block.hash : block.number === read[0].block.number)) : null;
  const told = read.length > 1 && ordered(text, read);
  return {
    plain: Boolean(told) || (!checked && same === null && !/\b(?:consistent|in sync|synced|agree|match\w*)\b/i.test(text)),
    consistent: faults.length || missing.length ? false : same ?? (read.length > 1 ? gap < 60 : checked ? true : null), status: faults.length ? "values_differ" : checked ? "values_match" : "blocks_read", summary: said.join(" "),
    states: read.map(({ key, block }) => `${nameOf(key)}: block ${block.number}, ${new Date(block.time * 1000).toISOString()}, ${block.txs} transactions, ${block.gasUsed}/${block.gasLimit} gas, base fee ${block.baseFee} wei`),
  };
}

export const blockChains = (text, fallback) => { const named = [...new Set(mentions(text).map(({ key }) => key))].filter((key) => CHAINS[key]); return named.length ? named : fallback; };
export { list };
