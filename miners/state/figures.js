import { inUnits } from "../chain/rpc.js";
import { mentions, nameOf } from "./heights.js";
import { big, blockAt, readNew } from "./nodes.js";

const comma = (value) => Number(value).toLocaleString("en-US", { maximumFractionDigits: Math.abs(value) < 1 ? 8 : 4 });
const SIZE = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9 };
const AMOUNT = /(?<![\w.#])\$?(\d[\d,]*(?:\.\d+)?)\s*(k|m|bn?|thousand|million|billion)?\b(?!\s*(?:%|percent|blocks?|confirmations?|minutes?|hours?|days?|seconds?|decimals|bytes))/gi;
const AWAY = /\b(?:lock\w*|escrow\w*|deposit\w*|sent|burn(?:t|ed)?|source|reserves?)\b/i;

// Figures that the caller reads off two or more chains and wants reconciled.
export function reconcile(text, keys) {
  if (/0x[0-9a-f]{40}/i.test(text) || keys.length < 2) return null;
  const clean = text.replace(/\b(?:chain ?id|eip155|block|height|nonce)\s*[:#=]?\s*\d[\d,]*/gi, " ");
  const named = mentions(clean);
  const amounts = [...clean.matchAll(AMOUNT)].map((match) => ({ value: Number(match[1].replaceAll(",", "")) * (SIZE[match[2]?.toLowerCase()] ?? 1), from: match.index, to: match.index + match[0].length }));
  const got = {};
  for (const { value, from, to } of amounts) {
    const next = named.find((one) => one.from >= to && one.from - to < 45 && !/[.?!;,]|\band\b/.test(clean.slice(to, one.from)));
    const last = named.filter((one) => one.to <= from && from - one.to < 60 && !/[.?!;]/.test(clean.slice(one.to, from))).at(-1);
    const key = last && got[last.key] === undefined ? last.key : next?.key;
    if (key && got[key] === undefined) got[key] = value;
  }
  const rows = keys.filter((key) => got[key] !== undefined).map((key) => ({ key, value: got[key] }));
  if (rows.length < 2) return null;
  const fee = clean.match(/\bfees?\b(?: of| was| is|:)?\s*\$?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s*(?:[A-Z]{2,6}\s+)?(?:bridge |relayer )?fee\b/i);
  const cost = fee ? Number((fee[1] ?? fee[2]).replaceAll(",", "")) : 0;
  const away = rows.find(({ key }) => { const at = named.find((one) => one.key === key); return AWAY.test(clean.slice(Math.max(0, at.from - 40), at.to + 30)); }) ?? rows[0];
  const others = rows.filter((row) => row !== away);
  const total = others.reduce((sum, { value }) => sum + value, 0);
  const summed = others.length > 1;
  const gap = Number((away.value - total - cost).toFixed(8));
  const same = Math.abs(gap) <= Math.max(1e-9, Math.abs(away.value) * 1e-9);
  const figures = `${nameOf(away.key)} shows ${comma(away.value)} and ${others.map(({ key, value }) => `${nameOf(key)} ${comma(value)}`).join(", ")}${summed ? `, ${comma(total)} together` : ""}`;
  const share = away.value ? Math.abs(gap / away.value) * 100 : 0;
  const summary = same ? `The figures agree: ${figures}${cost ? `, and the fee of ${comma(cost)} explains the gap` : ""}.`
    : `The figures don't agree: ${figures}. That is a gap of ${comma(Math.abs(gap))}, or ${share < 0.01 ? "under 0.01" : Number(share.toFixed(2))}%${cost ? `, after the fee of ${comma(cost)}` : ""}. ${gap < 0 ? `${summed ? "The other chains hold" : `${nameOf(others[0].key)} holds`} more than ${nameOf(away.key)} backs, which is the dangerous direction: stop minting until it is explained.` : "The usual causes are a message still in flight, a fee, or the two sides being read at different times."} Read both sides again at finalised blocks from about the same moment before you act.`;
  return { status: same ? "figures_match" : "figures_differ", consistent: same, summary };
}

// Bridged tokens, with the Ethereum contract that locks what backs them.
const BRIDGED = [
  { key: "arbitrum", name: "USDC.e", token: "0xff970a61a04b1ca14834a43f5de4533ebddb5cc8", lock: "0xcee284f754e854890e311e3280b767f80797180d", backs: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", decimals: 6 },
  { key: "optimism", name: "USDC.e", token: "0x7f5c764cbc14f9669b88837ca1490cca17c31607", lock: "0x99c9fc46f92e8a1c0dec1b1747d010903e884be1", backs: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", decimals: 6 },
  { key: "polygon", name: "USDC.e", token: "0x2791bca1f2de4661ed88a30c99a7a9449aa84174", lock: "0x40ec5b33f54e0e8a33a975908c5ba1c14e5bbbdf", backs: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", decimals: 6 },
  { key: "base", name: "USDbC", token: "0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca", lock: "0x3154cf16ccdb4c6d922629664174b904d80f2c35", backs: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", decimals: 6 },
];
export async function backing(text, keys) {
  const row = BRIDGED.find(({ key, name, token }) => text.toLowerCase().includes(token) || (keys.includes(key) && new RegExp(`\\b${name.replace(".", "\\.")}(?!\\w)|\\bbridged USDC\\b`, "i").test(text)));
  if (!row || !/\b(?:back(?:s|ed|ing)?|lock\w*|escrow\w*|collateral\w*|match\w*|reconcil\w*|redeem\w*|covers?|1:1)\b/i.test(text)) return null;
  const [minted, locked, far, near] = await Promise.all([
    readNew(row.key, [["eth_call", [{ to: row.token, data: "0x18160ddd" }, "latest"]]], ([word]) => (word?.length === 66 ? big(word) : null)),
    readNew("ethereum", [["eth_call", [{ to: row.backs, data: `0x70a08231${row.lock.slice(2).padStart(64, "0")}` }, "latest"]]], ([word]) => (word?.length === 66 ? big(word) : null)),
    blockAt(row.key), blockAt("ethereum"),
  ]);
  const covered = locked >= minted;
  const [m, l] = [minted, locked].map((value) => Number(inUnits(value, row.decimals)));
  return { address: row.token, status: covered ? "fully_backed" : "under_backed", consistent: covered, summary: `${row.name} on ${nameOf(row.key)} is ${covered ? "fully" : "not fully"} covered by the USDC locked on Ethereum: ${comma(m)} ${row.name} exists at ${nameOf(row.key)} block ${far.number.toLocaleString("en-US")}, and the bridge contract ${row.lock} holds ${comma(l)} USDC at Ethereum block ${near.number.toLocaleString("en-US")}, which is ${Number(((l / m) * 100).toFixed(2))}% of it. ${covered ? "The surplus is mostly withdrawals and deposits still on their way." : "Check for withdrawals in flight before you call it a shortfall."}` };
}
