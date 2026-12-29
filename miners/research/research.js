import { badInput, notFound } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, ask, tidy } from "../../lib/model.js";
import { encyclopedia } from "../search/pages.js";
import { cite, gist, studies } from "./evidence.js";

const RULES = `You answer a research question in one paragraph, from the numbered sources that were just found.
- The first sentence is the answer itself: what the evidence shows, with the size of the effect or the figure where a source gives it, and how sure it is. Then three to six sentences with what the main sources found, where they disagree, and the main limit of the evidence. Answer every part of the question.
- Cite each claim with its source's number in square brackets, such as [2]. Prefer reviews and large studies. Never cite a source for something it doesn't say, and never invent a study, a figure or a number.
- For well-established background that the sources leave out, you may add what is generally known, with no citation. If the sources don't answer the question, say so and give what is known.
Fields: "answer": the paragraph. "used": the numbers of the sources you cited. "brief": the answer in one plain sentence of at most 80 characters.`;

const short = (text, max = 80) => (text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);

export async function research({ question }, ai, now = Date.now()) {
  if ((question.match(/\p{L}{2,}/gu) ?? []).length < 2) throw badInput("Send the research question.");
  const [papers, pages] = await Promise.all([studies(question, 5), encyclopedia(question).catch(() => [])]);
  const sources = [
    ...papers.map((one) => ({ name: `${one.title} (${cite(one)})`, url: one.url, text: gist(one.text), about: `study${one.cited ? `, cited ${one.cited} times` : ""}` })),
    ...pages.slice(0, 1).map(({ title, url, text, passages = [] }) => ({ name: `Wikipedia: ${title}`, url, text: `${text} ${passages.join(" ")}`.slice(0, 1600), about: "encyclopedia" })),
  ];
  if (!sources.length) throw notFound(`I found no study or article on ${question.slice(0, 100)}.`);
  const listed = sources.map(({ name, text, about }, i) => `[${i + 1}] (${about}) ${name}: ${text}`).join("\n\n");
  const said = await ask(ai, RULES, `${question}\n\n[Sources]\n${listed.slice(0, 8000)}\n\n[Today is ${new Date(now).toISOString().slice(0, 10)}.]`, ({ answer, used, brief }) => {
    const body = tidy(answer, 2600);
    const numbers = [...new Set([...(Array.isArray(used) ? used : []).map(Number), ...[...body.matchAll(/\[(\d+)\]/g)].map(([, n]) => Number(n))])].filter((n) => sources[n - 1]).sort((a, b) => a - b);
    return body.length > 60 ? { body, numbers, brief: tidy(brief, 80) } : null;
  }, { model: MODEL_SMALL, maxTokens: 2400 }).catch(() => null);
  if (said) {
    const cited = said.numbers.map((n) => sources[n - 1]);
    return { answer: `${said.body}${cited.length ? ` Sources: ${said.numbers.map((n) => `[${n}] ${sources[n - 1].name}`).join("; ")}.` : ""}`, brief: said.brief || short(said.body), sources: cited.map(({ url, name }) => url ?? name), source_count: cited.length, judged_by: SMALL_NAME };
  }
  const best = sources.slice(0, 4);
  const line = ({ name, text }) => `${name}: ${(text.match(/[^.!?]+[.!?](?=\s|$)/g) ?? [text]).slice(-2).join("").trim()}`;
  return { answer: `What the closest sources report. ${best.map(line).join(" ")}`.slice(0, 2600), brief: short(`Closest source: ${best[0].name}`), sources: best.map(({ url, name }) => url ?? name), source_count: best.length, judged_by: null };
}
