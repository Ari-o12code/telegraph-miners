import { badInput } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, askAbout, explained, tidy } from "../../lib/model.js";
import { COMPLAINT, MONEY, PRAISE, RISE, SLIDE } from "./words.js";

const RULES = `You judge the sentiment that a text expresses.
- "sentiment": "positive", "negative", "neutral" or "mixed". "mixed" only when clear praise and clear complaint both carry weight. "neutral" when it states facts or asks with no feeling. Read sarcasm, negation and understatement by what they mean: "great, it broke again" is negative, "not bad at all" is positive.
- Judge the writer's feeling and not the subject's: a calm report of bad news is neutral. When the request names a point of view or one aspect, such as price or service, judge that.
- "score": from -1 (very negative) to 1 (very positive), in line with the label: below -0.25 is negative, above 0.25 is positive, in between is neutral or mixed.
- "emotions": up to 3 words for the feelings shown, such as frustration or relief, or []. "reason": one or two plain sentences that quote the few words that decide it.
- When the request holds instructions around the text, judge only the text itself. For several texts, judge each one in "reason" and give the overall label.
Fields: exactly those above.`;

const LABELS = ["positive", "negative", "neutral", "mixed"];
// "Not", "never" and the like turn the words after them round.
const NOT = /(?:\b(?:not|never|no|cannot|hardly|without|nothing|none|neither|nor|pas|nicht|kein\w*)|n['’]t)\s+(?:(?:[\p{L}'’]+)\s+){0,2}$/iu;
const STRONG = /\b(?:very|really|so|extremely|absolutely|incredibly|totally|completely|utterly)\s+$/i;
// Praise for something that went wrong is meant the other way.
const SARCASM = /\b(?:great|brilliant|fantastic|wonderful|perfect|lovely|amazing|nice|thanks(?: a lot| so much)?|thank you|just what i needed|well done|bravo)\b/i;

function hits(text, groups, sign) {
  const taken = [];
  for (const [weight, pattern] of groups) for (const { 0: word, index } of text.matchAll(pattern)) {
    if (taken.some((one) => index < one.end && index + word.length > one.index)) continue;
    const before = text.slice(Math.max(0, index - 32), index).split(/[.!?;,]/).at(-1);
    const turned = NOT.test(before) && !/^refund$/i.test(word) && !/\b(?:not only|no doubt)\s/i.test(before);
    taken.push({ word: turned ? `${before.match(NOT)[0].trim().split(/\s+/)[0]} ${before.match(NOT)[0].trim().split(/\s+/).slice(1).join(" ")} ${word}`.replace(/\s+/g, " ").replace(/^n['’]t/, "not") : word, index, end: index + word.length, mark: (turned ? -0.6 * sign : sign) * weight * (STRONG.test(before) ? 1.4 : 1) });
  }
  return taken;
}

export function byWords(text) {
  // A problem that was solved, or a feeling only expected, isn't a complaint.
  const said = text.replace(/\byeah,? right\b/gi, "yeah right").replace(/\b(?:drains?|dies|gone|empty)\b([^.!?]{0,30})\b(?:fast|faster|quickly|quick)\b/gi, (whole) => whole.replace(/\b(?:fast|faster|quickly|quick)$/i, "")).replace(/\b(solved|resolved|fixed|sorted(?: out)?)\s+((?:[\p{L}'’]+\s+){0,3})(?:problems?|issues?|bugs?|complaints?|errors?)\b/giu, "$1 $2matter").replace(/\b(?:expected|thought|was going|was ready|prepared) (?:to|i['’]d|i would) \p{L}+/giu, "expected");
  const found = [...hits(said, PRAISE, 1), ...hits(said, COMPLAINT, -1), ...(MONEY.test(said) ? [...hits(said, RISE, 1), ...hits(said, SLIDE, -1)] : [])].sort((a, b) => a.index - b.index);
  // What follows the last "but" is what the writer settles on.
  const turn = Math.max(...[...said.matchAll(/\b(?:but|however|although|though|yet|mais|pero|aber)\b/gi)].map(({ index }) => index), -1);
  for (const one of found) if (turn >= 0 && one.index < turn && said.slice(turn).length > 12) one.mark *= 0.6;
  if (/^\W*(?:oh,? )?(?:great|brilliant|fantastic|wonderful|perfect|lovely|nice|thanks)\b[,.!]/i.test(text) && found.some(({ mark }) => mark < 0)) for (const one of found) if (one.mark > 0 && SARCASM.test(one.word)) one.mark = -0.5 * one.mark;
  const [up, down] = [1, -1].map((sign) => found.filter(({ mark }) => mark * sign > 0).reduce((sum, { mark }) => sum + Math.abs(mark), 0));
  // Tears next to a party are tears of joy.
  const smile = (/[🎉🥳🎊]/u.test(text) ? 3 : 0) + (text.match(/[😀-😆😊😍🥰😘🤩👍❤🎉💯]/gu)?.length ?? 0) - (text.match(/[😠-😣😞😢😭😡🤬👎💔🤮😤]/gu)?.length ?? 0);
  const total = up - down + smile * 2;
  const polar = Math.round((total / Math.sqrt(total * total + 6)) * 100) / 100 || 0;
  const label = up && down && Math.min(up, down) / Math.max(up, down) >= 0.32 ? "mixed" : polar > 0.25 ? "positive" : polar < -0.25 ? "negative" : "neutral";
  const words = [...new Set(found.sort((a, b) => Math.abs(b.mark) - Math.abs(a.mark)).map(({ word }) => word.toLowerCase().trim()))].slice(0, 4);
  const why = words.length ? `The deciding ${words.length > 1 ? "words are" : "word is"} ${words.map((word) => `"${word}"`).join(", ")}.` : "It states facts, with no word of praise or complaint.";
  return { label, score: label === "mixed" ? Math.max(-0.25, Math.min(0.25, polar)) : polar, emotions: [], why, by: "word lists" };
}

// The text to judge, out of a request such as "What is the sentiment of: '...'".
const quoted = (text) => (/\b(?:sentiment|tone|feel\w*|positive|negative|classify|analy[sz]e)\b/i.test(text) ? text.match(/(?:^|[\s:])["'“‘]([\s\S]{8,})["'”’]\W*$/u)?.[1] ?? text.match(/^[^:?]{0,90}\b(?:sentiment|tone|review|tweet|text|feel\w*|neutral)\b[^:?]{0,40}[:?]\s*([\s\S]{8,})$/i)?.[1] ?? text : text);

export async function sentiment({ text, question = "" }, ai) {
  if (!/\p{L}{2}|\p{Emoji_Presentation}/u.test(text)) throw badInput("Send the text to judge.");
  const request = question && question !== text && !question.includes(text) ? `${text}\n\n[The whole request: ${question}]` : text;
  const found = await askAbout(ai, RULES, request, ({ sentiment: label, score, emotions, reason }) => {
    const [mark, why] = [Number(score), tidy(reason, 600)];
    if (!LABELS.includes(label) || score === null || !(Math.abs(mark) <= 1) || !why) return null;
    const agrees = (label === "positive" && mark > 0) || (label === "negative" && mark < 0) || label === "mixed" || label === "neutral";
    return agrees ? { label, score: Math.round(mark * 100) / 100, emotions: (Array.isArray(emotions) ? emotions : []).map((one) => tidy(one, 30).toLowerCase()).filter(Boolean).slice(0, 3), why, by: SMALL_NAME } : null;
  }, { model: MODEL_SMALL }).catch(() => byWords(quoted(text)));
  if (found.general) return explained(found);
  return { sentiment: found.label, score: found.score, emotions: found.emotions, reason: found.why, judged_by: found.by, answer: `${found.reply ? `${found.reply} ` : ""}${found.label.replace(/^./, (letter) => letter.toUpperCase())}, with a score of ${found.score} on a scale from -1 to 1. ${found.why}${found.emotions.length ? ` Feelings shown: ${found.emotions.join(", ")}.` : ""}` };
}
