import { badInput } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, askAbout, explained, phrases, tidy } from "../../lib/model.js";

const RULES = `You pick the keywords and key phrases of a text.
- Choose the terms that say what the text is about: its main subjects, named people, places, products, methods and technical terms, the most important first. Keep multi-word terms whole ("machine learning", not "machine" and "learning"). Use the text's own words, in lower case unless they are names or acronyms.
- Give the number asked for. If none is asked for, give 5 to 10, fewer for a very short text. No filler words, no near-duplicates, nothing that the text doesn't say.
- When the request holds instructions around the text, take the keywords from the text itself only.
Fields: "keywords": the list. "topic": the subject in at most eight words.`;

const STOP = new Set("a an and are as at be been but by can could did do does for from had has have he her his how i if in into is it its may more most my no not of on or our she should so some such than that the their them then there these they this those to too up us was we were what when which who why will with would you your also about after all any because before between both each extract keywords key phrases following list main text give please most other over only own same very just one two new said says like many much make made".split(" "));

// Phrases between stop words and punctuation, scored by how often their words turn up together.
export function byRules(text, count = 8) {
  const body = text.replace(/^[^:\n]{0,120}\b(?:keywords?|key ?phrases?|key terms)\b[^:\n]{0,80}:\s*/i, "");
  const runs = body.split(/[^\p{L}\p{N}\s'’-]+|\n/u).flatMap((part) => {
    const out = [[]];
    for (const word of part.split(/\s+/).filter(Boolean)) STOP.has(word.toLowerCase()) || /^\d+$/.test(word) ? out.push([]) : out.at(-1).push(word);
    return out.filter((run) => run.length && run.length <= 4 && run.join("").length > 2);
  });
  const [often, near] = [new Map(), new Map()];
  for (const run of runs) for (const word of run) {
    const key = word.toLowerCase();
    often.set(key, (often.get(key) ?? 0) + 1);
    near.set(key, (near.get(key) ?? 0) + run.length);
  }
  const marks = new Map();
  for (const run of runs) {
    const name = run.map((word) => (/[A-Z]/.test(word.slice(1)) ? word : word.toLowerCase())).join(" ");
    marks.set(name, (marks.get(name) ?? 0) + run.reduce((sum, word) => sum + near.get(word.toLowerCase()) / often.get(word.toLowerCase()), 0));
  }
  return [...marks].sort((a, b) => b[1] - a[1]).map(([name]) => name).slice(0, count);
}

const WORDS = { three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20 };
export const wanted = (text) => {
  const said = text.match(/\b(\d{1,2}|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)\s+(?:\w+\s+){0,3}(?:keywords?|key ?phrases?|key terms|tags|terms)\b/i)?.[1];
  return said ? WORDS[said.toLowerCase()] ?? Number(said) : null;
};

export async function extract({ text, question = "" }, ai) {
  if ((text.match(/\p{L}{2,}/gu) ?? []).length < 3) throw badInput("Send the text to take keywords from.");
  const count = wanted(`${question} ${text.slice(0, 300)}`);
  const request = question && question !== text && !question.includes(text) ? `${text}\n\n[The whole request: ${question}]` : text;
  const found = await askAbout(ai, RULES, request, ({ keywords, topic }) => {
    const list = [...new Map(phrases(keywords, 30, 80).map((term) => [term.toLowerCase(), term])).values()].slice(0, count ?? 12);
    return list.length ? { keywords: list, topic: tidy(topic, 80) || null, judgedBy: SMALL_NAME } : null;
  }, { model: MODEL_SMALL, maxTokens: 1200 }).catch(() => ({ keywords: byRules(text, count ?? 8), topic: null, judgedBy: "word statistics" }));
  if (found.general) return explained(found);
  if (!found.keywords.length) throw badInput("That text has no keywords to take.");
  return { keywords: found.keywords, topic: found.topic, keyword_count: found.keywords.length, judged_by: found.judgedBy, answer: `${found.reply ? `${found.reply} ` : ""}Keywords: ${found.keywords.join(", ")}.${found.topic ? ` The text is about ${found.topic.replace(/\.$/, "")}.` : ""}` };
}
