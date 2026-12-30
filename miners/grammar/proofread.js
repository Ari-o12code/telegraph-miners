import { badInput } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, askAbout, explained, tidy } from "../../lib/model.js";
import { grammarAdvice } from "./advice.js";
import { byRules } from "./rules.js";

const RULES = `You proofread text for spelling, grammar and punctuation.
- Correct only real errors: spelling, agreement, tense, articles, wrong words (their and there, its and it's, affect and effect), missing or wrong punctuation, capitals and run-ons. Keep the writer's words, meaning, tone, dialect (US or UK spelling) and line of thought. Never rewrite for style.
- When the request holds instructions around the text, such as "check this sentence", proofread only the text itself.
- If nothing is wrong, give the text back unchanged with no changes listed.
Fields: "original": the text you proofread. "corrected": the full corrected text. "changes": a list of objects, one for each correction, with "from", "to" and "why" (at most eight words), or []. "language": its language in English.`;

// A question about grammar, with no text of its own to correct.
const isQuestion = (text) => /^\W*(?:when|why|how|what|which|who|should|explain|describe|define|(?:is it|do (?:i|you|we)|can (?:i|you)) (?=.*\bor\b))[^:"“]*[?.]?\s*$/i.test(text) || (/\?\s*$/.test(text) && /\b(?:apostrophes?|commas?|semi-?colons?|clauses?|plurals?|possessives?|tenses?|verbs?|nouns?|gerunds?|hyphens?)\b/i.test(text) && !/[:"“]/.test(text));

export async function proofread({ text, question = "" }, ai) {
  if (!/\p{L}{2}/u.test(text)) throw badInput("Send the text to proofread.");
  const request = question && question !== text && !question.includes(text) ? `${text}\n\n[The whole request: ${question}]` : text;
  const said = await askAbout(ai, RULES, request, ({ corrected, changes, language, original }) => {
    const fixed = tidy(corrected, 6000);
    if (!fixed || !Array.isArray(changes)) return null;
    return { corrected: fixed, original: tidy(original, 6000), language: tidy(language, 40) || null, changes: changes.filter((one) => one && typeof one === "object" && one.from !== one.to).map(({ from, to, why }) => ({ from: tidy(from, 200), to: tidy(to, 200), why: tidy(why, 100) })).slice(0, 40) };
  }, { model: MODEL_SMALL, maxTokens: 3000, effort: "medium" }).catch((error) => {
    // A question about grammar needs more than checks.
    const found = isQuestion(text) ? null : byRules(text);
    const known = found ? null : grammarAdvice(text);
    if (known) return { general: known, by: "rules" };
    if (!found) throw error;
    return { ...found, by: "rules" };
  });
  if (said.general) return explained(said);
  const lead = said.reply ? `${said.reply} ` : "";
  const same = said.changes.length === 0 || said.corrected === said.original;
  const list = same ? [] : said.changes.map(({ from, to, why }) => `"${from}" to "${to}"${why ? ` (${why})` : ""}`);
  return {
    has_errors: !same, error_count: list.length, corrected_text: said.corrected, corrections: list, language: said.language, judged_by: said.by ?? SMALL_NAME,
    answer: same ? `${lead}${said.by ? "No errors found by the standard spelling and grammar checks. The text can stand as written" : "No errors found. The text is correct as written"}: ${said.corrected}` : `${lead}Corrected: ${said.corrected} ${list.length === 1 ? "1 correction" : `${list.length} corrections`}: ${list.join("; ")}.`,
  };
}
