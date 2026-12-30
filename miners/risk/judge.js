import { MODEL_NAME, ask, clean } from "../../lib/model.js";

const RULES = `You rate the risk of one payment or blockchain transaction, as a fraud and anti-money-laundering analyst would.
Judge only from the facts given. Facts marked "Looked up" were read from the chain or from sanctions and scam lists, and outrank what the sender claims.
- Low (0.05 to 0.29): ordinary amounts to known parties, passed checks, habits that match.
- Medium (0.30 to 0.59): one or two mild signs, such as a new payee, a large amount or an odd hour, with nothing worse.
- High (0.60 to 0.84): several signs together, or one strong one, such as structuring under a reporting limit, card testing, mismatched countries with a new device, an unlimited approval to an unknown contract, or changed bank details.
- Critical (0.85 to 0.98): sanctioned parties, mixers, known scam or drainer wallets, stolen funds, or a plain scam.
- Tornado Cash is a mixer that the US took off its sanctions list in March 2025, so call it a mixer and not sanctioned.
- An ordinary transaction with no warning sign is low, even when little is known about it. Never invent facts, names or amounts.
- When the request lists several payments and asks which one is the problem, choose the one with the strongest warning sign, and rate that one.
Fields: "pick": the number of the chosen payment when a numbered list of options is given, or null. "risk_score": a number from 0 to 1. "signals": up to 6 short phrases, each one a fact from the text that raises or lowers the risk. "reason": one or two plain sentences that give the deciding facts and, when the risk is not low, what to do.`;

const tidy = (text, max) => clean(text, max).replace(/\s*[\u2013-\u2015]\s*/g, ", ").replace(/[\u2010-\u2012]/g, "-");

export function judge(ai, text, facts) {
  return ask(ai, RULES, facts ? `${text}\n\n[Looked up: ${facts}]` : text, ({ risk_score, signals, reason, pick }) => {
    const score = Number(risk_score);
    const why = tidy(reason, 500);
    if (!(score >= 0 && score <= 1) || !why) return null;
    return { score, signals: (Array.isArray(signals) ? signals : []).filter((line) => typeof line === "string").map((line) => tidy(line, 140)).filter(Boolean).slice(0, 6), reason: why, pick: Number(pick) || null, model: MODEL_NAME };
  });
}
