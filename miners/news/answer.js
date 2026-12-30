import { unavailable } from "../../lib/errors.js";
import { lookUp } from "../answers/wiki.js";
import { hackerNewsArchive } from "./feeds.js";
import { findHeadlines, topicIn, windowOf } from "./headlines.js";
import { sortHeadline, tell, wants } from "./judge.js";

const SITE = /\b(?:hacker ?news|HN|ycombinator|y combinator)\b/i;
const FILLER = /\b(?:hacker ?news|ycombinator|algolia|HN|items?|matching|exact|number|count|total|results?)\b/gi;
const day = (at) => new Date(at).toISOString().slice(0, 10);

// A dated list from Hacker News, whose whole archive can be searched.
async function fromArchive(topic, question, now) {
  const text = `${topic} ${question}`;
  const span = windowOf(text, now);
  const subject = (topicIn(topic).replace(FILLER, " ").replace(/\s+/g, " ").trim() || topicIn(question.replace(FILLER, " "))).slice(0, 120);
  const { total, items } = await hackerNewsArchive(subject, span);
  const oldest = /\boldest (?:first|to newest)\b|\bchronological/i.test(text);
  const list = items.sort((a, b) => (oldest ? a.at - b.at : b.at - a.at));
  const span_text = day(span.from) === day(span.to) ? `on ${day(span.from)}` : `from ${day(span.from)} to ${day(span.to)}`;
  const say = ({ title, at }) => `"${title}" (${day(at)})`;
  return {
    topic: subject, window: span_text, count: total, headlines: list.slice(0, 20).map(({ title, source }) => `${title} (${source})`), urls: list.slice(0, 20).map(({ url }) => url), published: list.slice(0, 20).map(({ at }) => new Date(at).toISOString()),
    top_headline: list[0]?.title ?? null, as_of: `${new Date(now).toISOString().slice(0, 16).replace("T", " ")} UTC`, sources: ["Hacker News"],
    answer: total ? `Hacker News has ${total} ${total === 1 ? "story" : "stories"} matching ${subject} ${span_text}. ${total > 15 ? "The first 15, " : "They are, "}${oldest ? "oldest" : "newest"} first: ${list.slice(0, 15).map(say).join("; ")}.` : `Hacker News has no stories matching ${subject} ${span_text}.`,
  };
}

export async function answerNews({ topic, question = "" }, ai, now, table) {
  const text = `${topic} ${question}`;
  const wanted = wants(topic, question);
  if (wanted === "sort") return sortHeadline(topic, question, ai);
  if (wanted !== "think" && SITE.test(text)) return fromArchive(topic, question, now ?? Date.now());
  if (wanted === "list") return findHeadlines({ topic, question }, now, table);
  const today = new Date(now ?? Date.now()).toISOString().slice(0, 10);
  const deep = wanted === "think";
  const [found, notes] = await Promise.all([findHeadlines({ topic, question: deep ? "" : question }, now, table).catch((error) => { if (!deep) throw error; return { headlines: [], urls: [], sources: [], top_headline: null }; }), lookUp(question || topic).catch(() => [])]);
  const lines = found.headlines.map((line, i) => `${line}, ${found.published?.[i]?.slice(0, 10) ?? "undated"}${found.details?.[i] ? `: ${found.details[i]}` : ""}`);
  const said = await tell(question || topic, lines, notes, ai, today, deep);
  const busy = "I can't reason about that right now.";
  if (!said && deep && !found.headlines.length) throw unavailable(`${busy} Try again shortly, or ask for the headlines on a topic.`);
  if (!said && deep) return { ...found, answer: `${busy} ${found.answer}` };
  if (!said) return found;
  const listed = !deep && found.top_headline ? ` ${found.answer}` : "";
  return { ...found, ...said, answer: `${said.answer}${listed}`.slice(0, 3000) };
}
