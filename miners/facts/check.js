import { badInput } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, ask, tidy } from "../../lib/model.js";
import { settle } from "./rules.js";
import { cite, gist, studies } from "../research/evidence.js";
import { bestSentence, encyclopedia, terms } from "../search/pages.js";

const RULES = `You check whether one claim is true, from the numbered sources that were just found and from what is well established.
- "verdict": "true" when the claim is right as stated. "false" when it is wrong, or its main point is. "misleading" when part of it is right but it leaves out or bends something that changes its meaning. "unverifiable" when neither the sources nor settled knowledge can decide it, as with a private matter, a prediction or an opinion.
- Judge the claim as it is worded, with its figures, dates, names and words such as "only", "never" and "first". A figure that is rounded in the usual way is still true.
- For anything that changes with time, trust the newest source over memory. When the sources say nothing about the claim, use settled knowledge and say so. Never invent a source or a figure.
- "reasoning": two to four plain sentences. The first gives the fact that decides it. Correct what the claim gets wrong. Put a source's number in square brackets after what it supports, such as [1].
Fields: "verdict", "reasoning", "used": the numbers of the sources you relied on. If the request asks a further question about the claim, answer it in "reasoning".`;

const VERDICTS = ["true", "false", "misleading", "unverifiable"];
const LEAD = { true: "True", false: "False", misleading: "Misleading", unverifiable: "This can't be verified" };
const SCIENCE = /\b(?:cause[sd]?|cures?|prevents?|reduces?|increases?|risk|health|disease|cancer|vaccines?|diet|drug|brain|climate|study|studies|scientists|evidence|effects?|treat(?:s|ment)?|children|sleep|coffee|vitamin|sugar|exercise)\b/i;
const strip = (text) => text.replace(/^\s*(?:please\s+)?(?:is it (?:true|a fact) that|is this (?:claim )?true|fact[- ]?check|verify|check)(?:\s+(?:this|the)(?:\s+(?:claim|statement))?)?\s*[:,-]?\s*/i, "").replace(/\s*(?:is (?:this|that|it) (?:true|right|correct)|verify this claim|true or false)\s*[.?]*\s*$/i, "").replace(/^["'“]|["'”]$/g, "").trim();

export async function checkClaim({ claim, question = "" }, ai, now = Date.now()) {
  const plain = strip(claim) || claim;
  if ((plain.match(/[\p{L}\p{N}]{2,}/gu) ?? []).length < 2) throw badInput("Send the claim to check as a full sentence.");
  const [pages, papers] = await Promise.all([encyclopedia(plain).catch(() => []), SCIENCE.test(plain) ? studies(terms(plain), 3).catch(() => []) : []]);
  const sources = [
    ...pages.slice(0, 3).map(({ title, url, text, facts, passages = [] }) => ({ name: `Wikipedia: ${title}`, url, text: `${text}${passages.join(" ")}${facts ? ` [Facts box: ${facts}]` : ""}`.slice(0, 1800) })),
    ...papers.map((one) => ({ name: `${one.title} (${cite(one)})`, url: one.url, text: gist(one.text, 700) })),
  ];
  const listed = sources.map(({ name, text }, i) => `[${i + 1}] ${name}: ${text}`).join("\n\n").slice(0, 6500);
  const extra = question && question !== claim && !question.includes(claim) ? `\n\n[The whole request: ${question}]` : "";
  const said = await ask(ai, RULES, `Claim: ${plain}${extra}\n\n[Sources]\n${listed || "None found."}\n\n[Today is ${new Date(now).toISOString().slice(0, 10)}.]`, ({ verdict, reasoning, used }) => {
    const [word, why] = [String(verdict).toLowerCase(), tidy(reasoning, 1500)];
    if (!VERDICTS.includes(word) || why.length < 20) return null;
    const numbers = [...new Set([...(Array.isArray(used) ? used : []).map(Number), ...[...why.matchAll(/\[(\d+)\]/g)].map(([, n]) => Number(n))])].filter((n) => sources[n - 1]).sort((a, b) => a - b);
    return { verdict: word, why, numbers };
  }, { model: MODEL_SMALL, maxTokens: 2000 }).catch(() => null);
  if (said) {
    const cited = said.numbers.map((n) => sources[n - 1]);
    return { claim: plain, verdict: said.verdict, reasoning: said.why, sources: cited.map(({ url, name }) => url ?? name), judged_by: SMALL_NAME, answer: `${LEAD[said.verdict]}. ${said.why}${cited.length ? ` Sources: ${said.numbers.map((n) => `[${n}] ${sources[n - 1].name}`).join("; ")}.` : ""}` };
  }
  const settled = settle(plain, pages);
  if (settled) return { claim: plain, verdict: settled.verdict, reasoning: settled.why, sources: [settled.page.url].filter(Boolean), judged_by: "the article's own words", answer: `${LEAD[settled.verdict]}. ${settled.why}` };
  const near = bestSentence(pages, plain);
  const why = near ? `I can't weigh the claim right now. The closest passage I found, in Wikipedia's "${near.title}", says: ${near.line}` : "I can't weigh the claim right now, and I found no passage that settles it.";
  return { claim: plain, verdict: "unverifiable", reasoning: why, sources: near ? [pages.find(({ title }) => title === near.title)?.url].filter(Boolean) : [], judged_by: null, answer: `${LEAD.unverifiable} yet. ${why}` };
}
