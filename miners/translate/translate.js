import { badInput } from "../../lib/errors.js";
import { MODEL_NAME, ask, tidy } from "../../lib/model.js";
import { fromMemory, split } from "./memory.js";

const RULES = `You translate text, as a professional translator whose first language is the target language would.
- Give the whole meaning in natural words, in the tone and register of the original, with its names, numbers, units, placeholders, links and line order kept. Translate an idiom by its meaning. Never add, drop or explain anything inside the translation.
- When the request holds instructions around the text, such as "translate this into French", translate only the text itself. When a word has two possible senses, pick the one that fits the text.
- Use the script that the target language is normally written in. Honour a variety that is named, such as Brazilian Portuguese or Simplified Chinese.
- If the text is already in the target language, give it back unchanged.
Fields: "translation": the translated text alone. "source_language": the language of the original, in English. "target_language": the language you translated into, in English. "note": one short sentence on a choice that a reader should know, such as formal or informal, or null.`;

// No tidying of dashes here, since they can belong to the language.
const plain = (text, max) => String(text ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f<>]+/g, " ").trim().slice(0, max);

export async function translate({ text, target_language: target = "", question = "" }, ai) {
  if (!/\p{L}/u.test(text)) throw badInput("Send the text to translate.");
  const whole = question && question !== text && !question.includes(text) ? `\n\n[The whole request: ${question}]` : "";
  if (!target && !/\b(?:in|into|to|auf|en)\s+\p{L}{3,}/iu.test(`${text} ${question}`)) throw badInput("Name the language to translate into.");
  const said = await ask(ai, RULES, `${target ? `Translate into: ${target}\n\n` : ""}Text: ${text}${whole}`, ({ translation, source_language: from, target_language: to, note }) => {
    const done = plain(translation, 9000);
    return done ? { done, from: tidy(from, 60) || null, to: tidy(to, 60) || target, note: tidy(note, 220) } : null;
  }, { maxTokens: 3500 }).then((found) => ({ ...found, by: MODEL_NAME })).catch(async (error) => {
    const { to, body } = split(text, question, target);
    if (!to) throw error;
    return { ...await fromMemory(body, to), note: "", by: "MyMemory" };
  });
  const line = said.done.replace(/\s+/g, " ");
  return { translation: said.done, source_language: said.from, target_language: said.to, brief: line.length <= 80 ? line : line.slice(0, 80).trim(), note: said.note || null, judged_by: said.by, answer: `${said.done}\n\nTranslated from ${said.from ?? "the original"} into ${said.to}.${said.note ? ` ${said.note}` : ""}` };
}
