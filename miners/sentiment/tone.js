import { badInput } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, askAbout, explained, tidy } from "../../lib/model.js";

const RULES = `You judge the sentiment that a text expresses.
- "sentiment": "positive", "negative", "neutral" or "mixed". "mixed" only when clear praise and clear complaint both carry weight. "neutral" when it states facts or asks with no feeling. Read sarcasm, negation and understatement by what they mean: "great, it broke again" is negative, "not bad at all" is positive.
- Judge the writer's feeling and not the subject's: a calm report of bad news is neutral. When the request names a point of view or one aspect, such as price or service, judge that.
- "score": from -1 (very negative) to 1 (very positive), in line with the label: below -0.25 is negative, above 0.25 is positive, in between is neutral or mixed.
- "emotions": up to 3 words for the feelings shown, such as frustration or relief, or []. "reason": one or two plain sentences that quote the few words that decide it.
- When the request holds instructions around the text, judge only the text itself. For several texts, judge each one in "reason" and give the overall label.
Fields: exactly those above.`;

const LABELS = ["positive", "negative", "neutral", "mixed"];
const GOOD = /\b(?:love[ds]?|lovely|great|excellent|amazing|awesome|wonderful|fantastic|perfect(?:ly)?|happy|pleased|delighted|best|good|nice|helpful|friendly|fast|quick(?:ly)?|easy|smooth(?:ly)?|recommend(?:ed)?|thank(?:s|ful| you)?|enjoy(?:ed|able)?|beautiful|impress(?:ed|ive)|reliable|comfortable|brilliant|superb|relieved|proud|excited|worth)\b/gi;
const BAD = /\b(?:hate[ds]?|terrible|awful|horrible|worst|bad|poor(?:ly)?|broken?|broke|useless|disappoint(?:ed|ing|ment)|slow|rude|waste[ds]?|refund|crash(?:es|ed)?|fail(?:s|ed|ure)?|angry|annoy(?:ed|ing)|frustrat(?:ed|ing)|never again|problem|unacceptable|scam|dirty|late|missing|sad|worried|scared|expensive|defective|ignored|painful|regret|dies|logged me out|expected (?:so much )?more)\b/gi;

export function byWords(text) {
  let score = 0;
  // "No refund" is a complaint, though "no problem" is not.
  const count = (pattern, sign) => { for (const match of text.matchAll(pattern)) score += !/^refund$/i.test(match[0]) && /\b(?:not|never|no|isn['’]t|wasn['’]t|don['’]t|didn['’]t|hardly)\s+(?:\w+\s+){0,2}$/i.test(text.slice(Math.max(0, match.index - 24), match.index)) ? -sign : sign; };
  count(GOOD, 1);
  count(BAD, -1);
  const [good, bad] = [text.match(GOOD)?.length ?? 0, text.match(BAD)?.length ?? 0];
  const polar = Math.max(-1, Math.min(1, Math.round((score / Math.max(2, good + bad)) * 100) / 100));
  const label = good && bad && Math.abs(polar) <= 0.25 ? "mixed" : polar > 0.25 ? "positive" : polar < -0.25 ? "negative" : "neutral";
  const words = [...new Set([...(text.match(BAD) ?? []), ...(text.match(GOOD) ?? [])].map((word) => word.toLowerCase()))].slice(0, 4);
  return { label, score: polar, emotions: [], why: words.length ? `The deciding words are ${words.map((word) => `"${word}"`).join(", ")}.` : "No word in it carries praise or complaint.", by: "word lists" };
}

export async function sentiment({ text, question = "" }, ai) {
  if (!/\p{L}{2}|\p{Emoji_Presentation}/u.test(text)) throw badInput("Send the text to judge.");
  const request = question && question !== text && !question.includes(text) ? `${text}\n\n[The whole request: ${question}]` : text;
  const found = await askAbout(ai, RULES, request, ({ sentiment: label, score, emotions, reason }) => {
    const [mark, why] = [Number(score), tidy(reason, 600)];
    if (!LABELS.includes(label) || score === null || !(Math.abs(mark) <= 1) || !why) return null;
    const agrees = (label === "positive" && mark > 0) || (label === "negative" && mark < 0) || label === "mixed" || label === "neutral";
    return agrees ? { label, score: Math.round(mark * 100) / 100, emotions: (Array.isArray(emotions) ? emotions : []).map((one) => tidy(one, 30).toLowerCase()).filter(Boolean).slice(0, 3), why, by: SMALL_NAME } : null;
  }, { model: MODEL_SMALL }).catch(() => byWords(text));
  if (found.general) return explained(found);
  return { sentiment: found.label, score: found.score, emotions: found.emotions, reason: found.why, judged_by: found.by, answer: `${found.reply ? `${found.reply} ` : ""}${found.label.replace(/^./, (letter) => letter.toUpperCase())}, with a score of ${found.score} on a scale from -1 to 1. ${found.why}${found.emotions.length ? ` Feelings shown: ${found.emotions.join(", ")}.` : ""}` };
}
