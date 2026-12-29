import { badInput, notFound } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, ask, tidy } from "../../lib/model.js";
import { headlines, liveFigures } from "./live.js";
import { bestSentence, encyclopedia, posted, terms } from "./pages.js";

const RULES = `You answer a question from search results that were just fetched.
- The first sentence is the answer itself, with the exact name, figure, version or date, and as of when. Then one to three sentences with the facts that support it and which source says so. Answer every part of the question.
- Use the results. "Live figures" were read seconds ago and outrank everything else, then the newest dated result. Never use remembered facts for anything that changes, such as prices, office holders, versions, scores or events.
- If the results don't hold the answer, say so in the first sentence, then give the nearest thing they do say. For advice or background that doesn't change with time, you may add what you know and call it general knowledge. Never invent a source, a figure or a date.
Fields: "answer": the full reply in plain sentences. "used": the numbers of the results you used.`;

const first = (text, count = 2) => (text.match(/[^.!?]+(?:[.!?](?=\s|$)|$)(?:(?<=\b(?:Inc|Ltd|Co|Dr|Mr|St|U\.S)\.)[^.!?]*[.!?])?/g) ?? [text]).slice(0, count).join("").trim();

// Without the model: the sentence nearest the question, then the opening of the first page.
function closest(wiki, text) {
  const best = bestSentence(wiki, text);
  const opening = `${first(wiki[0].text)} (Wikipedia, "${wiki[0].title}")`;
  return !best || opening.includes(best.line) ? opening : `${best.line} (Wikipedia, "${best.title}") ${first(wiki[0].text, 1)}`;
}

export async function search({ query, question = "" }, env, now = Date.now()) {
  const text = question && question !== query && question.length > query.length ? question : query;
  if ((text.match(/[\p{L}\p{N}]/gu) ?? []).length < 2) throw badInput("Send what to search for.");
  const [figures, wiki, news, links] = await Promise.all([liveFigures(text, env), encyclopedia(text).catch((error) => { console.error("wikipedia", error?.code ?? error?.name); return []; }), headlines(terms(text), text, env), posted(text).catch(() => [])]);
  const results = [
    ...wiki.map(({ title, text: body, facts, passages, url, date }) => ({ title, url, date, body: `${body}${facts ? ` [Facts box: ${facts}]` : ""}${passages?.length ? ` [From the article] ${passages.join(" ")}` : ""}`, from: "Wikipedia" })),
    ...news.map(({ title, url, date }) => ({ title, url, date, body: "", from: "news" })),
    ...links.map(({ title, url, date }) => ({ title, url, date, body: "", from: "web" })),
  ].filter(({ url }) => url);
  if (!results.length && !figures.length) throw notFound(`I found nothing on ${text.slice(0, 80)}.`);
  const today = new Date(now).toISOString().slice(0, 10);
  const listed = results.map(({ title, date, body, from }, i) => `${i + 1}. (${from}${date ? `, ${date}` : ""}) ${title}${body ? `: ${body}` : ""}`).join("\n").slice(0, 13_000);
  const said = await ask(env?.AI, RULES, `${text}\n\n${figures.length ? `[Live figures]\n${figures.join("\n")}\n\n` : ""}[Results]\n${listed}\n\n[Today is ${today}.]`, ({ answer, used }) => {
    const body = tidy(answer, 1800);
    return body.length > 10 ? { answer: body, used: (Array.isArray(used) ? used : []).map(Number).filter((n) => results[n - 1]), judged_by: SMALL_NAME } : null;
  }, { model: MODEL_SMALL, maxTokens: 1500 }).catch(() => null);
  const near = news.filter(({ close }) => close);
  const plain = [figures[0], !figures.length && wiki[0] ? said ? "" : closest(wiki, text) : "", near[0] ? `In the news: ${near.slice(0, 3).map(({ title, date }) => `"${title}"${date ? `, ${date}` : ""}`).join("; ")}.` : ""].filter(Boolean).join(" ");
  const order = said?.used.length ? [...said.used.map((n) => results[n - 1]), ...results.filter((_, i) => !said.used.includes(i + 1))] : results;
  return {
    query: text.slice(0, 300), answer: said?.answer ?? (plain || `The closest pages: ${results.slice(0, 3).map(({ title }) => title).join("; ")}.`),
    results: order.slice(0, 8).map(({ title }) => title), urls: order.slice(0, 8).map(({ url }) => url), live_figures: figures, searched_at: `${new Date(now).toISOString().slice(0, 16).replace("T", " ")} UTC`, judged_by: said?.judged_by ?? null,
  };
}
