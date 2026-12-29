import { badInput, unavailable } from "../../lib/errors.js";
import { readPeriod } from "../../lib/period.js";
import { DAY_MS } from "../../lib/dates.js";
import { readFeed, readFrontPages } from "./feeds.js";

const PERIOD = /\b(?:in|from|over|during|within|for|since)?\s*(?:the\s+)?(?:last|past|previous)\s+(?:\w+\s+)?(?:hours?|days?|weeks?|months?|years?)\b|\b(?:today|yesterday|this (?:week|month|morning|year)|right now|now|currently|\d+ (?:hours?|days?|weeks?) ago|\d+\s?(?:h|d))\b['’]?s?/gi;
const ASK = /\b(?:please|what(?:'s|’s| is| are)?|which|give me|show me|list|find|get|fetch|tell me|can you|do you have|is there|are there|any|the|a|some|all|latest|recent|newest|top|breaking|current|new|major|main|biggest|most important|news|headlines?|stories|story|articles?|updates?|happening|happened|going on|about|on|regarding|concerning|related to|covering|for|in|with|from|of|and their (?:urls?|links?|sources?)|with (?:urls?|links?)|\d{1,2}|three|five|ten)\b/gi;
const COMMON = new Set("the a an of in on for to and or with by at from about news latest".split(" "));

// The subject inside a question such as "What are the latest headlines about Nvidia this week?"
export function topicIn(text) {
  const quoted = text.match(/["“]([^"”]{2,80})["”]/)?.[1];
  if (quoted) return quoted;
  const plain = text.replace(/\b(?:since|between|before|after|from|in|on|during)\s+(?:\d{1,2}(?:st|nd|rd|th)?\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\b[\s\d,]*(?:(?:and|to|until)\b.*)?/gi, " ").replace(PERIOD, " ").replace(/[?!.,;:]+(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  const after = plain.match(/\b(?:about|regarding|concerning|related to|covering|on|for|of|in|from|with)\s+(?!(?:the\s+)?(?:news|headlines?|stories)\b)(.+)$/i)?.[1];
  const wanted = (after && /\b(?:news|headlines?|stories|happening|latest|updates?|going on)\b/i.test(plain) ? after : plain.split(" ").length > 6 || /\b(?:news|headlines?|latest|stories)\b/i.test(plain) ? plain.replace(ASK, " ") : plain).replace(/^(?:the|a|an)\s+/i, "").replace(/\s+/g, " ").trim();
  return /^(?:world|today|general|us|global|international)?$/i.test(wanted) ? "" : wanted.slice(0, 120);
}

export function windowOf(text, now) {
  const hours = text.match(/\b(?:last|past|previous)\s+(\d{1,3})\s*(?:hours?|hrs?|h)\b/i)?.[1] ?? (/\b(?:last|past) hour\b/i.test(text) ? 1 : null);
  if (hours) return { from: now - Math.max(1, Number(hours)) * 3_600_000, to: now, label: `the last ${hours} ${Number(hours) === 1 ? "hour" : "hours"}` };
  const today = new Date(now).toISOString().slice(0, 10);
  const range = readPeriod(text, today);
  if (!range) return { from: now - 7 * DAY_MS, to: now, label: "the last 7 days" };
  const from = Math.max(Date.parse(`${range[0]}T00:00:00Z`), 0);
  return { from: range[0] === today ? now - DAY_MS : from, to: Math.min(now, Date.parse(`${range[1]}T23:59:59Z`)), label: range[0] === today ? "the last 24 hours" : range[1] === today ? `since ${range[0]}` : `${range[0]} to ${range[1]}` };
}

const words = (text) => new Set(text.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((word) => word.length > 1 && !COMMON.has(word)));
const alike = (one, two) => {
  const [a, b] = [words(one), words(two)];
  const shared = [...a].filter((word) => b.has(word)).length;
  return shared / Math.max(1, Math.min(a.size, b.size)) > 0.7;
};

export function rank(items, topic, { from, to }, newest = false) {
  const wanted = words(topic);
  const dated = items.filter(({ at }) => at === null || (at >= from - 3_600_000 && at <= to + 3_600_000));
  const scored = dated.map((one, order) => {
    const said = words(one.title);
    const hits = [...wanted].filter((word) => said.has(word) || [...said].some((other) => other.startsWith(word) || (word.length > 4 && word.startsWith(other) && other.length > 3))).length;
    return { ...one, order, match: wanted.size ? hits / wanted.size : 1 };
  });
  const close = scored.filter(({ match }) => match >= (wanted.size < 3 ? 0.9 : 0.5));
  const kept = [];
  const step = ({ match }) => Math.round(match * 4);
  for (const one of close.sort((a, b) => step(b) - step(a) || (newest ? (b.at ?? 0) - (a.at ?? 0) : a.order - b.order))) if (!kept.some((other) => alike(one.title, other.title))) kept.push(one);
  return kept.slice(0, 10);
}

export async function findHeadlines({ topic: given, question = "" }, now = Date.now()) {
  const text = `${given} ${question}`;
  if (text.trim().length < 2) throw badInput("Name the topic to find headlines on.");
  const topic = topicIn(given) || (given.trim() && !/\b(?:news|headlines?|world|general|top|today)\b/i.test(given) ? given.trim().slice(0, 120) : topicIn(question));
  const window = windowOf(topic ? text : `${text} last 24 hours`, now);
  if (window.from > now) throw badInput("That period is in the future.");
  const days = Math.max(1, Math.min(365, Math.ceil((now - window.from) / DAY_MS)));
  const bing = readFeed("bing", topic, days);
  // Google can be slow to refuse, so give it a short while once Bing has enough.
  const enough = bing.then((items) => (items.length >= 5 ? new Promise((resolve) => setTimeout(resolve, 1500, [])) : new Promise(() => {})), () => new Promise(() => {}));
  const read = await Promise.allSettled([Promise.race([readFeed("google", topic, days), enough]), bing, ...(topic ? [] : [readFrontPages()])]);
  if (topic && !read.some(({ value }) => value?.length)) read.push(...(await Promise.allSettled([readFeed("wide", topic)])));
  const good = read.filter(({ status }) => status === "fulfilled").map(({ value }) => value);
  if (!good.some((feed) => feed.length) && read.some(({ status }) => status === "rejected")) throw read.find(({ reason }) => reason)?.reason ?? unavailable("The news feeds did not answer. Try again shortly.");
  const found = rank(good.flat(), topic, window, /\b(?:latest|newest|most recent)\b/i.test(text));
  const about = topic ? `on ${topic}` : "in the news";
  const during = /^(?:since|\d)/.test(window.label) ? window.label.replace(/^\d/, "from $&") : `for ${window.label}`;
  const base = { topic: topic || "top stories", window: window.label, as_of: new Date(now).toISOString().slice(0, 16).replace("T", " ") + " UTC", sources: [...new Set(good.flat().map(({ feed }) => feed))] };
  if (!found.length) return { ...base, headlines: [], urls: [], top_headline: null, answer: `I found no headlines ${about} ${during}.` };
  const say = ({ title, source, at }) => `"${title}"${source || at ? ` (${[source, at && new Date(at).toISOString().slice(0, 10)].filter(Boolean).join(", ")})` : ""}`;
  return {
    ...base, headlines: found.map(({ title, source }) => `${title}${source ? ` (${source})` : ""}`), urls: found.map(({ url }) => url), published: found.map(({ at }) => (at ? new Date(at).toISOString() : "")), top_headline: found[0].title,
    answer: `The top headline ${about} ${during} is ${say(found[0])}.${found.length > 1 ? ` Other headlines: ${found.slice(1, 6).map(say).join("; ")}.` : ""}`,
  };
}
