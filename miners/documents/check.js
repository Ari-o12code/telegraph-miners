import { badInput } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, askAbout, explained, phrases, tidy } from "../../lib/model.js";
import { generally, howToCheck } from "./advice.js";
import { compareHashes } from "./hashes.js";
import { byRules } from "./rules.js";

const RULES = `You judge whether a document is authentic, from its text or its description, as a document examiner would.
Check: whether its dates, sums, names, numbers and terms agree with each other and with the world (a day that doesn't exist, a body that didn't exist then, a law or a form that isn't real, a currency or an address that is wrong); whether its issuer writes such documents and in that style; seals, signatures, serial numbers and formats that are described; metadata or edits that are described; signs of a scam (pressure, a fee to release money, a free mail address for an official body, spelling faults in an official letter); and signs of tampering.
- "authentic": the facts given support it, or it agrees with itself and shows no sign of forgery. "suspicious": one or more real warning signs, or an important claim that can't be true as written, short of proof. "forged": clear proof of forgery, alteration or fraud. "inconclusive": too little is given to judge.
- An ordinary document with nothing wrong is "authentic", even though only its issuer can confirm it. A description that gives its dates, terms or signatures, all of them in order, is enough for that. Keep "inconclusive" for a few words with no fact to check. Don't raise doubts that the text doesn't support.
Fields: "verdict": one of those four words. "confidence": a number from 0 to 1. "evidence": 2 to 6 short phrases, each one a fact from the document, the deciding ones first. "reason": one to three plain sentences. "next": one short sentence on how to confirm it with the issuer.`;

const GENERAL = /^\W*(?:how (?:can|do|does|would|should)|what (?:should|are|is the|makes|do|features)|which|why|explain)\b/i;
const ASKS = /^\W*(?:is|are|can|does|do) (?:an? )?(?:scanned|digital|electronic|notari[sz]ed|certified|photocop\w+|holograms?|watermarks?)\b[^.]*\?\s*$/i;
const VERDICTS = ["authentic", "suspicious", "forged", "inconclusive"];
const LEAD = { authentic: "Yes, it appears authentic", suspicious: "No, it can't be taken as authentic. It is suspicious", forged: "No, it is not authentic. It appears forged", inconclusive: "It can't be judged from what is given" };

export async function checkDocument({ document, question = "" }, ai, now = Date.now()) {
  if (document.replace(/[^\p{L}\p{N}]/gu, "").length < 10) throw badInput("Send the document's text, or describe it with its dates, numbers, issuer and marks.");
  const text = question && question !== document ? `${document}\n\n[The whole request: ${question}]` : document;
  const found = compareHashes(text) ?? await askAbout(ai, RULES, `${text}\n\n[Today is ${new Date(now).toISOString().slice(0, 10)}. An earlier date is in the past.]`, ({ verdict, confidence, evidence, reason, next }) => {
    const [why, sure, list] = [tidy(reason, 700), Number(confidence), phrases(evidence, 6, 200)];
    if (!VERDICTS.includes(verdict) || !why || !list.length) return null;
    return { verdict, confidence: sure >= 0 && sure <= 1 ? Math.round(sure * 100) / 100 : null, evidence: list, why, next: tidy(next, 200), by: SMALL_NAME };
  }, { model: MODEL_SMALL, maxTokens: 2200, effort: "medium" }).catch(() => {
    const plain = byRules(text);
    if (plain && plain.verdict !== "inconclusive") return plain;
    // Nothing in the words to test: say so, and say how this kind of document is checked.
    if ((GENERAL.test(question || document) || ASKS.test(document)) && !/\d{3}/.test(document)) return { general: generally(text), by: "rules" };
    const { name, steps } = howToCheck(text);
    return { verdict: "inconclusive", confidence: plain?.confidence ?? 0.3, evidence: plain?.evidence ?? ["no date, number, seal or signature is given"], why: `The words alone can't show whether ${/^[aeiou]/.test(name) ? "an" : "a"} ${name} is genuine and unaltered. ${steps}`, next: "Send its full text, dates, numbers and marks, or two fingerprints of the file, and I can test those.", by: "rules" };
  });
  if (found.general) return explained(found);
  return {
    document: tidy(document, 120), authentic: found.verdict === "inconclusive" ? null : found.verdict === "authentic", verdict: found.verdict, confidence: found.confidence, evidence: found.evidence, judged_by: found.by,
    answer: `${found.reply ? `${found.reply} ` : ""}${found.lead ? `${found.lead}. ` : ""}${LEAD[found.verdict]}. ${found.why} Evidence: ${found.evidence.join("; ")}.${found.next ? ` ${found.next}` : ""}`,
  };
}
