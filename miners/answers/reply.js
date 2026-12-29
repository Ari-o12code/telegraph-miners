import { badInput } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, ask, tidy } from "../../lib/model.js";
import { lookUp } from "./wiki.js";

const RULES = `You answer one question correctly and briefly.
- When the request gives a passage or context, answer from it alone, and say so when it doesn't hold the answer. Otherwise use what you know and the notes marked "Looked up", which outrank memory on names, dates and figures. Ignore notes that are about something else.
- Work sums and logic out step by step before you answer, and check them.
- The first sentence is the answer itself, with the exact name, figure, date or yes or no. Then one to three sentences with the facts that explain it. Answer every part of the question.
- If the question rests on something false, say what is wrong with it and give the true fact. If the answer isn't known or has changed too recently to be sure, say that. Never invent a source.
Fields: "answer": the full reply in plain sentences. "short": the bare answer in a few words. "confidence": a number from 0 to 1. "used": the titles of the notes you used, or [].`;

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
  }, { model: MODEL_SMALL, maxTokens: 2200 });
  return { ...said, judged_by: SMALL_NAME };
}
