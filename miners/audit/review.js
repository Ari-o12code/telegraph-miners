import { badInput } from "../../lib/errors.js";
import { MODEL_NAME, askAbout, explained, phrases, tidy } from "../../lib/model.js";
import { judgeDesign } from "./designs.js";
import { findWeaknesses, looksLikeSource, ownerPowers } from "./patterns.js";
import { publishedSource } from "./source.js";

const RULES = `You audit smart contracts. Report what an attacker, or an owner acting badly, could do with this contract.
Trace each external function: who can call it, what it checks, what it changes, and what it calls. Look for reentrancy, missing or wrong access control, open initializers, unsafe delegatecall and upgrades, price manipulation and flash loans, unchecked calls and token returns, overflow before Solidity 0.8, signature replay, weak randomness, rounding and share inflation, denial of service, front-running, locked funds, and hidden mint, fee or blocklist powers.
- Report only what the code or the description shows. Checked arithmetic in 0.8, onlyOwner on an admin function, and tested library code are not findings. A missing receive function, event or way to recover stray coins is "low" at most, and so is trust in the depositor's own choice. Never invent a function or a line.
- Severity: "critical": funds can be stolen, or control taken, by anyone. "high": the same with some condition, or a badly broken function. "medium": limited loss, or trust placed in one key. "low": hardening. A power that only the owner or admin holds is "medium" at most, and a failure that needs years, a faulty deployment or a hostile implementation is "low". A widely used contract is rarely "critical": name the exact call an attacker makes today, or lower it. When a question asks about one weakness, deal with it first.
Fields: "findings": up to 8 objects, worst first, each with "severity", "title" (at most 12 words, naming the weakness and the function) and "fix" (one short sentence), or []. "risk": "critical", "high", "medium", "low" or "none", the worst finding's severity. "summary": one to three plain sentences: whether it is safe to use, and the deciding reason.`;

// The owner's own powers and far-off failures are never the worst grade.
const CAPS = [[2, /\b(?:owner|admin|governance|centrali[sz]\w*|privileged|multisig|blacklist\w*|blocklist\w*|upgrade\w*|pause\w*)\b/i], [1, /\b(?:constructor|block (?:number|height)|2\^|event|zero address|timestamp)\b/i]];
const OPEN = /\b(?:anyone|any (?:user|caller)|unprotected|missing|no access|without access|public|open)\b/i;
const LEVELS = ["none", "low", "medium", "high", "critical"];
const CHARS = 14_000;
const ADDRESS = /\b0x[0-9a-f]{40}\b/i;

function report({ findings, risk, summary, reply = "", about = "", proxy = false, powers = [], judgedBy, cut = false }) {
  const count = findings.length;
  const list = findings.slice(0, 5).map(({ severity, title, fix }) => `${title} (${severity})${fix ? `: ${fix.replace(/\.$/, "")}` : ""}`).join("; ");
  const lead = risk === "none" ? "No vulnerability found" : `${risk.replace(/^./, (letter) => letter.toUpperCase())} risk, with ${count} ${count === 1 ? "finding" : "findings"}`;
  const notes = [powers.length && `The owner can ${powers.join(", ")}.`, proxy && "It is a proxy, so its code can be replaced.", cut && "Only the first part of its source was read."].filter(Boolean).join(" ");
  return {
    risk_level: risk, safe: LEVELS.indexOf(risk) <= 1, vulnerability_count: count, findings: findings.map(({ severity, title }) => `${severity}: ${title}`), fixes: findings.map(({ fix }) => fix).filter(Boolean), owner_powers: powers, judged_by: judgedBy,
    answer: `${reply ? `${reply} ` : ""}${about ? `${about}: ` : ""}${lead}. ${summary}${count ? ` Findings: ${list}.` : ""}${notes ? ` ${notes}` : ""}`,
  };
}

export async function audit({ contract, question = "" }, ai) {
  const whole = question && question !== contract ? `${contract}\n${question}` : contract;
  const code = looksLikeSource(whole);
  const address = code ? null : whole.match(ADDRESS)?.[0];
  if (!address && whole.replace(/[^\p{L}]/gu, "").length < 15) throw badInput("Send a contract address or its source code.");
  const read = address ? await publishedSource(address, whole) : null;
  const source = read?.code ?? whole;
  const known = findWeaknesses(source);
  const powers = read || code ? ownerPowers(source) : [];
  if (powers.length) known.push({ severity: "medium", title: `trust in one key: the owner can ${powers.join(", ")}`, where: null });
  known.sort((a, b) => LEVELS.indexOf(b.severity) - LEVELS.indexOf(a.severity));
  const about = read ? `${read.name} at ${address} on ${read.chainName}` : "";
  const hints = known.length ? `\n[Patterns matched, to confirm or dismiss: ${known.map(({ title, where }) => `${title}${where ? ` in ${where}` : ""}`).join("; ")}]` : "";
  const text = `${about ? `${about}, compiled with ${read.compiler || "an unknown compiler"}.\n${question ? `Request: ${question}\n` : ""}` : ""}${source.slice(0, CHARS)}${hints}`;
  const shared = { about, proxy: read?.proxy, powers, cut: source.length > CHARS };
  try {
    const found = await askAbout(ai, RULES, text, ({ findings, risk, summary }) => {
      const said = tidy(summary, 700);
      if (!said || !LEVELS.includes(risk) || !Array.isArray(findings)) return null;
      const list = findings.filter((one) => LEVELS.indexOf(one?.severity) > 0 && one.title).map(({ severity, title, fix }) => ({ severity: LEVELS[Math.min(LEVELS.indexOf(severity), ...(OPEN.test(title) ? [] : CAPS.filter(([, about]) => about.test(title)).map(([most]) => most)))], title: phrases([title], 1, 140)[0], fix: tidy(fix, 220) })).filter(({ title }) => title).slice(0, 8);
      const worst = list.reduce((most, { severity }) => Math.max(most, LEVELS.indexOf(severity)), 0);
      return { findings: list, risk: LEVELS[worst], summary: said };
    }, { maxTokens: 3000 });
    if (found.general) {
      const { risk_level, safe, vulnerability_count, findings: named, fixes } = judgeDesign(whole);
      return { ...(named.length ? { risk_level, safe, vulnerability_count, findings: named, fixes } : {}), ...explained(found) };
    }
    return report({ ...found, ...shared, judgedBy: MODEL_NAME });
  } catch (error) {
    if (!read && !code) {
      return { ...judgeDesign(whole), owner_powers: [], judged_by: "known weaknesses" };
    }
    // The weakness that the question asks about, beside what the patterns see.
    const asked = question ? judgeDesign(question) : null;
    const topic = asked && !/^(?:No vulnerability|The description names)/.test(asked.answer) ? asked.answer : "";
    const summary = known.length ? "These come from pattern checks of the source." : "None of the pattern checks matched, which is no proof that it is safe.";
    return report({ findings: known.map(({ severity, title, where }) => ({ severity, title: `${title}${where ? ` in ${where}` : ""}` })), risk: known[0]?.severity ?? "none", summary: `${summary}${topic ? ` ${topic}` : ""}`, ...shared, judgedBy: "pattern checks" });
  }
}
