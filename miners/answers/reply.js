import { badInput } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, ask, tidy } from "../../lib/model.js";
import { bestSentence, closest, encyclopedia } from "../search/pages.js";
import { lookUp } from "./wiki.js";

const RULES = `You answer one question correctly and briefly.
- When the request gives a passage or context, answer from it alone, and say so when it doesn't hold the answer. Otherwise use what you know and the notes marked "Looked up", which outrank memory on names, dates and figures. Ignore notes that are about something else.
- Work sums and logic out step by step before you answer, and check them.
- The first sentence is the answer itself, with the exact name, figure, date or yes or no. Then one to three sentences with the facts that explain it. Answer every part of the question.
- If the question rests on something false, say what is wrong with it and give the true fact. If the answer isn't known or has changed too recently to be sure, say that. Never invent a source.
Fields: "answer": the full reply in plain sentences. "short": the bare answer in a few words. "confidence": a number from 0 to 1. "used": the titles of the notes you used, or [].`;

// A piece of writing, an opinion, a ranking or a sum can't come from an article.
const TASK = /^\W*(?:please |can you |could you )?(?:write|rewrite|draft|compose|turn|convert|sort|rank|order|translate|summari[sz]e|give|suggest|fix|correct|complete|solve|calculate|if)\b|\d[^?]*\b(?:how many|how much|before|left|average|percent|total|discount|altogether)\b|\d\s*[-+*/x×÷%]\s*\d/i;

// Without the model: the nearest sentence in the passage given, or in Wikipedia.
async function nearest(question, given) {
  if (given) {
    const [, passage, asked] = question.match(/(?:context|passage)[^:]{0,20}:([\s\S]+?)(?:\bquestion\s*:\s*([\s\S]+))?$/i) ?? [];
    const best = passage && bestSentence([{ title: "", text: passage.trim().replace(/[^.!?]$/, "$&.") }], asked ?? question.replace(passage, " "));
    return best && { answer: best.line, short_answer: null, confidence: 0.5, sources: ["the passage given"] };
  }
  if (TASK.test(question)) return null;
  const pages = await encyclopedia(question).catch(() => []);
  const answer = pages.length ? closest(pages, question) : null;
  return answer && { answer, short_answer: null, confidence: 0.5, sources: [`Wikipedia: ${pages[0].title}`] };
}

export async function reply({ question }, ai, now = Date.now()) {
  if (!/\p{L}{2}|\d/u.test(question)) throw badInput("Send the question to answer.");
  const given = question.length > 700 || /\b(?:context|passage|according to the (?:text|passage|following)|based on the (?:text|passage|following))\b/i.test(question);
  const notes = given ? [] : await lookUp(question).catch(() => []);
  const text = [question, notes.length && `[Looked up in Wikipedia: ${notes.map(({ title, text: body }) => `${title}: ${body}`).join(" | ")}]`, `[Today is ${new Date(now).toISOString().slice(0, 10)}.]`].filter(Boolean).join("\n\n");
  const said = await ask(ai, RULES, text, ({ answer, short, confidence, used }) => {
    const [body, sure] = [tidy(answer, 2500), Number(confidence)];
    if (!body) return null;
    const titles = new Set((Array.isArray(used) ? used : []).map(String));
    return { answer: body, short_answer: tidy(short, 200) || null, confidence: sure >= 0 && sure <= 1 ? sure : null, sources: notes.filter(({ title }) => titles.has(title)).map(({ title }) => `Wikipedia: ${title}`) };
  }, { model: MODEL_SMALL, maxTokens: 2200 }).then((found) => ({ ...found, judged_by: SMALL_NAME })).catch(async (error) => {
    const found = await nearest(question, given);
    if (!found) throw error;
    return { ...found, judged_by: "the closest passage" };
  });
  return said;
}
