import { MODEL_NAME, ask, tidy } from "./model.js";

// Questions that a looked-up figure alone doesn't answer: reasons, methods, comparisons and meaning.
const REASONING = /\bwhy\b|\bexplain\b|\b(?:differences?|distinction|relationship) (?:between|in|of|exists?)\b|\bdiffers?\b|\btrade-?offs?\b|\bimplications?\b|\bpros and cons\b|\bdistinguish\w*\b|\bhow (?:does|do|can|could|should|would|might|did) (?!(?:the |its |our |his |her |their )?\S+ (?:rank|score|stand|perform)\b)|\bwhat (?:[\w-]+ ){0,3}(?:risks|reasons?|causes?|factors?|steps?|mechanisms?|evidence|limitations?|drawbacks?|safeguards?|happens|explains|drives|would (?:happen|change|cause))\b|\bwhat (?:does|do|would|did) (?:\S+ ){1,8}(?:mean|imply|suggest|indicate|prove)\b|\bwhat is meant by\b|\bshould (?:a|an|one|(?:i|we|you) (?!avoid|open|click|trust|visit|patch|pay|send|accept|worry))\b/i;
// Two asks in one request, of which a lookup may cover only the first.
const SECOND = /\?[^?]*\w[^?]*\?|,? and (?:(?:also|then) )?(?:does|do|is|are|was|were|did|has|have|how|what|which|when|where|who|why|whether|say|state|tell|name|explain|describe|give|confirm|note)\b(?=.{8})/i;
export const asksWhy = (question) => REASONING.test(question ?? "");
export const wantsReasoning = (question) => asksWhy(question) || SECOND.test(question ?? "");

const rules = (field) => `You answer a question on ${field}, as an expert in it who is careful with facts.
- The first sentence is the answer itself. Then one to four plain sentences with the reason and the main thing that could mislead. Answer every part of the question, and name each thing that it compares.
- [Looked up] holds what was just read from a live source. Use its figures as written there, never turned into millions or trillions, and never contradict them. Take any other figure only from the question. If a part of the question needs a live fact that isn't there, say that it wasn't read. Beyond that, state only well-established facts, and never invent a figure, a date, a name or an event.
Field: "answer": the full reply.`;

// A reasoned answer that goes before what was looked up. Null when the model is out or the question needs none.
export async function reasoned(ai, field, question, looked) {
  if (!ai || !wantsReasoning(question)) return null;
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), 45_000); });
  const said = ask(ai, rules(field), `${question}${looked ? `\n\n[Looked up] ${looked.slice(0, 2200)}` : ""}\n\n[Today is ${new Date().toISOString().slice(0, 10)}.]`, ({ answer }) => (tidy(answer, 1800).length > 40 ? { answer: tidy(answer, 1800), judged_by: MODEL_NAME } : null), { maxTokens: 1300, effort: "medium" }).catch(() => null);
  return Promise.race([said, late]).finally(() => clearTimeout(timer));
}
