import { badInput } from "../../lib/errors.js";
import { findTransaction, readBitcoin, readTransaction } from "./onchain.js";
import { judge } from "./judge.js";
import { known, mixer } from "./places.js";
import { combine, levelOf, lookAlike, optionsIn, readSigns, riskiest } from "./rules.js";
import { screenWallets } from "./wallets.js";

const HASH = /(?<![0-9a-zA-Z])(?:0x)?[0-9a-f]{64}(?![0-9a-zA-Z])/i;
const EVM = /(?<![0-9a-zA-Z])0x[0-9a-f]{40}(?![0-9a-zA-Z])/gi;
const OTHER = /(?<![0-9a-zA-Z])(?:bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34}|T[1-9A-HJ-NP-Za-km-z]{33})(?![0-9a-zA-Z])/g;
const RISKY = /\b(?:risk\w*|suspicious|fraud\w*|scam\w*|danger\w*|malicious|unsafe|illicit|launder\w*|block(?:ed)?|flag(?:ged)?|reject|stop|decline|worr\w+|drain\w*|poison\w*)\b/i;
const FINE = /\b(?:safe|legit\w*|ok(?:ay)?|fine|clean|approve|allow|genuine|trust\w*|go ahead|sign)\b/i;
const ASKS = /^\W*(?:is|are|was|does|do|did|can|could|should|would|will|has)\b|[.!?,:]\s*(?:is|are|does|do|can|could|should|would|will|has)\b/i;
const LEVELS = /\b(?:low|medium|high|critical)[- ]risk\b|\brisk (?:level|score|grade|rating)\b|\bhow (?:risky|safe)\b/i;
const NAMES = { low: "Low risk", medium: "Medium risk", high: "High risk", critical: "Critical risk" };

const join = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join("; ")}; and ${items.at(-1)}`);
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// Yes or no, when the question can take one and the grade is clear.
export function opening(question, level) {
  if (!ASKS.test(question) || LEVELS.test(question) || level === "medium") return "";
  const [risky, fine] = [RISKY.test(question), FINE.test(question)];
  if (risky === fine) return "";
  return (level === "low") === fine ? "Yes. " : "No. ";
}

const ADVICE = { low: "", medium: " Check who is on the other side before going on.", high: " Hold it until the other side is checked.", critical: " Don't send, sign or accept it." };

async function onChain(hash, text) {
  if (!hash) return null;
  const bitcoin = !hash.startsWith("0x") && !/\b(?:ethereum|eth|base|polygon|arbitrum|optimism|bsc|bnb|avalanche)\b/i.test(text);
  if (bitcoin) {
    const read = await readBitcoin(hash.toLowerCase()).catch(() => null);
    if (read) return read;
  }
  const found = await findTransaction(`0x${hash.toLowerCase().replace(/^0x/, "")}`, text);
  return found ? readTransaction(found) : null;
}

export async function assess({ transaction, question = "" }, ai, keep) {
  const text = question.includes(transaction) || question.length > transaction.length * 3 ? `${question}${question.includes(transaction) ? "" : `\n${transaction}`}` : `${question}\n${transaction}`.trim();
  if (!/[\p{L}\p{N}]{3}/u.test(text)) throw badInput("Send a transaction hash, or say what the payment is.");
  const hash = text.match(HASH)?.[0] ?? null;
  const given = [...new Set([...(text.match(EVM) ?? []).map((address) => address.toLowerCase()), ...(text.match(OTHER) ?? [])])].slice(0, 12);
  const options = optionsIn(question || transaction);
  const safest = /\bsafe(?:st)?\b/i.test((question || transaction).split(/[:?]/)[0]);
  const bare = (!safest && riskiest(options) ? riskiest(options) : text).replace(HASH, " ").replace(EVM, " ").replace(OTHER, " ");
  const chain = await onChain(hash, text);
  const people = [...new Set([...given, ...(chain?.people ?? [])])];
  const wallets = people.length > 0 ? await screenWallets(people, keep) : { checked: [], found: [] };
  const twins = lookAlike(given);
  const facts = [
    ...wallets.found.map(({ note, weight }) => ({ note, weight })),
    ...(chain?.signals ?? []),
    ...(twins ? [{ weight: 0.85, note: `${twins[0]} and ${twins[1]} start and end alike but differ in the middle, the mark of address poisoning` }] : []),
    ...(hash && !chain ? [{ weight: 0.35, note: "no public chain I read has a transaction with that hash, so it proves no payment" }] : []),
  ];
  const signs = readSigns(bare);
  const described = signs.signals.length + signs.calms.length > 0 || bare.trim().split(/\s+/).length > (hash || given.length ? 25 : 0);
  const clear = wallets.checked.length > 0 && wallets.found.length === 0 ? `I checked ${people.length === 1 ? "its wallet" : `${people.length} wallets`} against the ${join(wallets.checked).replaceAll(";", ",")}, and found nothing.` : "";
  const named = given.map((address) => known(address) ?? mixer(address)).filter(Boolean);
  const did = chain ? `On ${chain.chain}${chain.block ? ` in block ${chain.block}` : ""}, ${chain.from} ${chain.did}.` : "";

  const looked = [did, ...facts.map(({ note }) => note), clear, ...named.map((name) => `one address is the ${name}`)].filter(Boolean).join(" ");
  const numbered = options.length ? `${text}\n\n[Options: ${options.map((option, i) => `${i + 1}. ${option}`).join(" ")}]` : text;
  const said = described || options.length ? await judge(ai, numbered, looked).catch(() => null) : null;
  // What was read on the chain or the lists settles it when it is worse than the model's view.
  const settled = facts.some(({ weight }) => weight >= 0.8) && said && levelOf(said.score) !== levelOf(combine(facts)) && said.score < combine(facts);
  const opinion = settled ? null : said;
  const score = opinion ? Math.round(Math.min(0.98, Math.max(0.05, opinion.score)) * 100) / 100 : combine([...facts, ...(described ? signs.signals : [])], signs.calms);
  const level = levelOf(score);
  const chosen = options.length ? options[(opinion?.pick ?? 0) - 1] ?? (safest ? null : riskiest(options)) : null;
  const seen = described && !opinion ? signs : { signals: [], calms: [] };
  const ruled = [...facts, ...seen.signals].map(({ note }) => note);
  const signals = [...new Set([...facts.map(({ note }) => note), ...(opinion?.signals ?? []), ...ruled, ...seen.calms])].slice(0, 8);
  const raised = facts.length > 0 ? `${sentence(join(ruled))}.` : `What raises it: ${join(ruled)}.`;
  const lowered = seen.calms.length > 0 ? ` What lowers it: ${join(seen.calms)}.` : "";
  const reason = opinion ? opinion.reason : `${ruled.length > 0 ? raised : "Nothing about it stands out as risky."}${lowered}${ADVICE[level]}`;
  const summary = `${reason}${opinion && facts.length ? ` Looked up: ${join(facts.map(({ note }) => note))}.` : ""}`;
  return {
    risk_level: level, risk_score: score, signals: signals.length ? signals : ["no risk sign found"], summary: `${summary}${clear ? ` ${clear}` : ""}`, chain: chain?.chain ?? null, status: chain?.state ?? (hash ? "not_found" : null), checked: wallets.checked, judged_by: opinion?.model ?? "rules",
    ...(options.length ? { chosen } : {}),
    answer: `${chosen ? `${sentence(chosen)} is ${safest ? "the one to choose" : "the problem"}. ` : ""}${opening(question || transaction, level)}${NAMES[level]}, ${score} out of 1. ${summary}${did ? ` ${did}` : ""}${clear ? ` ${clear}` : ""}`,
  };
}
