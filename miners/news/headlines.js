import { badInput, unavailable } from "../../lib/errors.js";
import { readPeriod } from "../../lib/period.js";
import { DAY_MS } from "../../lib/dates.js";
import { events, fromTable, hackerNews, nasa, TABLE } from "./feeds.js";

const PERIOD = /\b(?:in|from|over|during|within|for|since)?\s*(?:the\s+)?(?:last|past|previous)\s+(?:\w+\s+)?(?:hours?|days?|weeks?|months?|years?)\b|\b(?:today|yesterday|this (?:week|month|morning|year)|right now|now|currently|\d+ (?:hours?|days?|weeks?) ago|\d+\s?(?:h|d))\b['’]?s?/gi;
const ASK = /\b(?:please|what(?:'s|’s| is| are)?|which|give me|show me|list|find|get|fetch|tell me|can you|do you have|is there|are there|any|the|a|some|all|most (?:recent|important|read|notable)|latest|recent|newest|fresh(?:est)?|hottest|top|breaking|current|new|major|main|key|leading|biggest|news|headlines?|stories|story|articles?|updates?|happening|happened|going on|about|on|regarding|concerning|related to|covering|for|in|with|from|of|and their (?:urls?|links?|sources?)|with (?:urls?|links?)|\d{1,2}|three|five|ten)\b/gi;
const COMMON = new Set("the a an of in on for to and or with by at from about news latest company industry sector stories story today happening".split(" "));

// The subject inside a question such as "What are the latest headlines about Nvidia this week?"
export function topicIn(text) {
  text = text.replace(/\bwhat(?:'s|’s| is) (?:new|up|happening|going on) (?=with|in|at)/i, "latest news ").replace(/\bwhat (?:are|is) (?:the )?(?:news )?(?:outlets|media|papers|press|people) saying about\b/i, "latest news about");
  const quoted = text.match(/["“]([^"”]{2,80})["”]/)?.[1];
  if (quoted) return quoted;
  const plain = text.replace(/\b(?:since|between|before|after|from|in|on|during)\s+(?:\d{1,2}(?:st|nd|rd|th)?\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\b[\s\d,]*(?:(?:and|to|until)\s+(?:\d{1,2}(?:st|nd|rd|th)?\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|now|today)\w*\b[\s\d,]*)?/gi, " ").replace(PERIOD, " ").replace(/[?!.,;:]+(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  const after = plain.match(/\b(?:about|regarding|concerning|related to|covering|on|for|of|in|from|with)\s+(?!(?:the\s+)?(?:news|headlines?|stories)\b)(.+)$/i)?.[1];
  const wanted = (after && /\b(?:news|headlines?|stories|happening|latest|updates?|going on)\b/i.test(plain) ? after : plain.split(" ").length > 6 || /\b(?:news|headlines?|latest|stories)\b/i.test(plain) ? plain.replace(ASK, " ") : plain).replace(/^(?:the|a|an)\s+/i, "").replace(/\s+/g, " ").trim().replace(/(\S)\s+(?:round-?up|digest|briefing|bulletin|coverage)$/i, "$1");
  return /^(?:world|today|general|us|global|international)?$/i.test(wanted) ? "" : wanted.slice(0, 120);
}

export function windowOf(text, now) {
  const hours = text.match(/\b(?:last|past|previous)\s+(\d{1,3})\s*(?:hours?|hrs?|h)\b/i)?.[1] ?? (/\b(?:last|past) hour\b/i.test(text) ? 1 : null);
  if (hours) return { from: now - Math.max(1, Number(hours)) * 3_600_000, to: now, label: `the last ${hours} ${Number(hours) === 1 ? "hour" : "hours"}` };
  const today = new Date(now).toISOString().slice(0, 10);
  const range = readPeriod(text, today);
  if (!range) return { from: now - 7 * DAY_MS, to: now, label: "the last 7 days" };
  // "News from 27 December 2026" means that day, not everything since.
  if (range[1] === today && range[0] < today && /\bfrom\s+(?:the\s+)?(?:\d{4}-\d\d-\d\d|\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?[a-z]{3,9}|[a-z]{3,9}\s+\d{1,2}(?!\d)(?:st|nd|rd|th)?)(?:,?\s*\d{4})?(?!\s*(?:to|until|onwards?|through|-))/i.test(text) && !/\b(?:since|to now|until|onwards?|today|last|past)\b/i.test(text)) range[1] = range[0];
  const from = Math.max(Date.parse(`${range[0]}T00:00:00Z`), 0);
  return { from: range[0] === today ? now - DAY_MS : from, to: Math.min(now, Date.parse(`${range[1]}T23:59:59Z`)), label: range[0] === today ? "the last 24 hours" : range[1] === today ? `since ${range[0]}` : range[0] === range[1] ? `on ${range[0]}` : `${range[0]} to ${range[1]}` };
}

const NAMES = [["european union", "eu"], ["world health organi[sz]ation", "whorg"], ["united nations", "unorg"], ["united states(?: of america)?", "usa"], ["united kingdom", "uk"], ["united arab emirates", "uae"], ["artificial intelligence", "ai"], ["electric (?:vehicle|car)s?", "evs"], ["federal reserve", "fed"]].map(([name, short]) => [new RegExp(`\\b${name}\\b`, "gi"), short]);
const short = (text) => NAMES.reduce((said, [name, to]) => said.replace(name, to), text).replace(/\bWHO\b/g, "whorg").replace(/\bUN\b/g, "unorg").replace(/\bU\.?S\.?(?![\w])/g, "usa").replace(/\bEVs?\b/g, "evs");
const FULL = { eu: "the European Union", whorg: "the World Health Organization", unorg: "the United Nations", usa: "the United States", uk: "the United Kingdom", uae: "the United Arab Emirates", ai: "AI", evs: "electric vehicles", fed: "the Federal Reserve" };
const words = (text) => new Set(short(text).toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((word) => word.length > 1 && !COMMON.has(word)));
const alike = (one, two, limit) => {
  const [a, b] = [words(one), words(two)];
  const shared = [...a].filter((word) => b.has(word)).length;
  return shared / Math.max(1, Math.min(a.size, b.size)) > limit;
};

// "space" is in spaces and spacecraft, but not in SpaceX.
// Nor is "Hera" in Herald.
const holds = (other, word) => {
  const rest = other.startsWith(word) ? other.slice(word.length) : null;
  if (rest === null || word.length < 4) return rest === "";
  return word.length === 4 ? /^(?:|[adelnrsy]|es|ed|er|ers|ing|ings|ly|ian|ians|ful|less|land|craft|\d+)$/.test(rest) : !/^[^adelnrsy]$/.test(rest);
};
// "Jane Doe, The Daily Paper" is a byline, and no headline.
const byline = ({ title, source }) => Boolean(source) && title.toLowerCase().endsWith(source.toLowerCase()) && title.length - source.length < 32 && /^[^,]{3,30}, /.test(title);
const stem = (word) => (word.length > 6 ? word.replace(/(?:ies|ics?|es|s|y)$/, "") : word.length > 4 ? word.replace(/(?:ies|es|s)$/, "") : word);

export function rank(items, topic, { from, to }, newest = false, floor = 0) {
  const wanted = [...words(topic)].map(stem);
  // A name in the topic counts double, so "UK housing market" prefers the UK over other housing markets.
  const names = new Set(short(topic).split(/\s+/).filter((word) => /^[A-Z]/.test(word) || Object.hasOwn(FULL, word)).flatMap((word) => [...words(word)].map(stem)));
  const weight = (word) => (names.has(word) && names.size < wanted.length ? 2 : 1);
  const whole = wanted.reduce((sum, word) => sum + weight(word), 0);
  const last = items.reduce((most, { at }) => Math.max(most, at), 0);
  const scored = items.filter((one) => one.at >= from && one.at <= to && !byline(one)).map((one) => {
    const share = (said) => (wanted.length ? wanted.filter((word) => said.some((other) => holds(other, word))).reduce((sum, word) => sum + weight(word), 0) / whole : 1);
    const match = share([...words(`${one.title} ${one.tags ?? ""}`)]);
    const early = wanted.length && one.title.toLowerCase().slice(0, 45).includes(wanted[0]) ? 1 : 0;
    return { ...one, match, score: match * 12 + share([...words(one.title)]) * 5 + (newest ? 0 : Math.log2(1 + one.heat) * 1.6 + one.weight + early) - ((last - one.at) / DAY_MS) * (newest ? 20 : 0.7) };
  });
  const kept = [];
  for (const one of scored.filter(({ match }) => match >= (floor || (wanted.length < 3 ? 0.9 : 0.5))).sort((a, b) => b.score - a.score)) {
    if (!kept.some((other) => alike(one.title, other.title, wanted.length ? 0.6 : 0.4))) kept.push(one);
    if (kept.length === 10) break;
  }
  return kept;
}

const sidesOf = (topic) => topic.split(/\s*(?:,|&|\/|\band\b|\bor\b)\s*/i).filter((side) => words(side).size);

// NASA's search wants every word, so a long subject is tried again by its first part, then by its two rarest words.
async function nasaOn(subject) {
  const long = [...words(subject)].sort((a, b) => b.length - a.length).slice(0, 2).join(" ");
  const tries = [...new Set([subject, sidesOf(subject)[0] ?? subject, long])];
  const lists = await Promise.all(tries.map((one) => nasa(one).catch(() => [])));
  return [...new Map(lists.flat().map((one) => [one.url, one])).values()];
}

// The outlet or body whose headline is wanted, as in "the latest WHO headline on ...".
function publisherIn(question, topic) {
  const name = question.match(/\b((?:[A-Z][\w.&'’-]*\s+){1,3})(?:(?:current|latest|newest|most recent|top|recent|lead)\s+)?(?:headlines?|stor(?:y|ies)|press releases?)\b/)?.[1].replace(/['’]s\b/, "").trim().replace(/^(?:(?:What|List|Give|Show|Find|The|Get|Current|Latest|Top|Name|Which|Is|Are|Any|Breaking|Recent)\s+)+/i, "");
  return !name || /^(?:What|List|Give|Show|Find|The|Get|Current|Latest|Top|Name|Which|Breaking|Recent|News|NASA|World|AI|US|UK)$/i.test(name) || topic.toLowerCase().includes(name.toLowerCase()) ? null : name;
}

const daysOf = ({ from, to }, most) => { const days = []; for (let day = new Date(to); day.getTime() >= from - DAY_MS / 2 && days.length < most; day = new Date(day.getTime() - DAY_MS)) days.push(day); return days; };

export async function findHeadlines({ topic: given, question = "" }, now = Date.now(), table = TABLE) {
  const { madeAt, oldest } = table;
  const text = `${given} ${question}`;
  if (text.trim().length < 2) throw badInput("Name the topic to find headlines on.");
  const topic = topicIn(given) || (given.trim() && !/\b(?:news|headlines?|world|general|top|today)\b/i.test(given) ? given.trim().slice(0, 120) : topicIn(question));
  let window = windowOf(text, now);
  if (!topic && window.label === "the last 7 days" && !/\b(?:7 days|week)\b/i.test(text)) window = windowOf("today", now);
  if (window.from > now) throw badInput("That period is in the future.");
  const keys = [...words(topic)].map(stem);
  // The table is a few hours old at most, so a short period is counted back from its newest row.
  const span = { from: Math.min(window.from, madeAt - Math.min(window.to - window.from, DAY_MS)), to: window.to };
  const newest = /\b(?:latest|newest|most recent)\b/i.test(text) && window.to - window.from <= DAY_MS;
  // NASA lists all of its own news, with the first lines of each story.
  const subject = topic.replace(/^NASA(?:['\u2019]s)?\s+/i, "");
  const agency = /\bNASA\b/i.test(text) && !/^NASA$/i.test(topic) ? await nasaOn(subject) : [];
  const fresh = agency.filter(({ at }) => at >= window.from - DAY_MS && at <= window.to);
  let own = rank(fresh, subject, { from: 0, to: now }, false, 0.6);
  // Asked for NASA's own headline, an older one that fits beats another outlet's that doesn't.
  const dated = !own.length && window.label === "the last 7 days" && !/\b(?:7 days|week|today)\b/i.test(text) ? rank(agency, subject, { from: 0, to: now }, false, 0.5)[0] : null;
  if (dated) own = [dated];
  let items = fromTable(table, keys, span);
  let found = rank(items, topic, span, newest);
  const publisher = topic ? publisherIn(question, topic) : null;
  if (publisher) {
    const by = fromTable(table, [...words(publisher)].map(stem), span);
    const theirs = rank([...items.filter(({ source }) => source.toLowerCase() === publisher.toLowerCase()), ...rank(by, publisher, span, newest, 0.9)], topic, span, newest, 0.5);
    if (theirs.length) found = [...theirs, ...found.filter(({ title }) => !theirs.some((one) => alike(one.title, title, 0.6)))].slice(0, 10);
  }
  const ownFirst = (list) => (own.length ? [...own.slice(0, 2), ...list.filter(({ title }) => !own.some((one) => alike(one.title, title, 0.6)))].slice(0, 10) : list);
  const early = window.from < oldest - DAY_MS;
  if (found.length < 3 || early) {
    const more = await Promise.allSettled([...(early || !topic ? daysOf(early ? { from: window.from, to: Math.min(window.to, oldest) } : window, 12).map(events) : []), ...(topic ? [hackerNews(topic, window)] : [])]);
    const good = more.filter(({ status }) => status === "fulfilled").flatMap(({ value }) => value);
    items = [...items, ...good];
    found = rank(items, topic, { from: Math.min(span.from, window.from - DAY_MS / 2), to: window.to + DAY_MS / 2 }, newest);
    if (!found.length && early && more.every(({ status }) => status === "rejected")) throw more[0].reason ?? unavailable("The news sources did not answer. Try again shortly.");
  }
  // "Shipping and logistics" is two subjects, and few headlines name both.
  const listed = given.includes(",") && words(given).size <= words(topic).size + 1 ? given : topic;
  const sides = sidesOf(listed);
  // "Lunar cargo, navigation and robotics" is one subject with parts, so its first part leads.
  if (sides.length > 2 && words(sides[0]).size > 1 && sides.slice(1).some((side) => words(side).size === 1)) sides.length = 1;
  if (found.length < 3 && sides.length === 1 && listed.includes(",")) found = rank(fromTable(table, [...words(sides[0])].map(stem), span), sides[0], span, newest, 0.9);
  if (found.length < 3 && sides.length > 1 && sides.length < 5) {
    const each = sides.map((side) => rank([...fromTable(table, [...words(side)].map(stem), span), ...items], side, span, newest));
    const mixed = Array.from({ length: 10 }, (_, i) => each.map((list) => list[i])).flat().filter(Boolean);
    for (const one of mixed) if (found.length < 10 && !found.some((other) => alike(one.title, other.title, 0.6))) found.push(one);
  }
  // No period was asked for and the week has nothing that names the subject: look at all years.
  let past = false;
  if (topic && window.label === "the last 7 days" && !/\b(?:7 days|week|latest|newest|today|now)\b/i.test(text) && !own.length && !(found[0]?.match >= 0.75)) {
    const years = { from: 0, to: now };
    const older = await hackerNews(subject, years, 1).catch(() => []);
    const best = rank([...agency, ...older], subject, years, false, 0.6);
    if (best.length && best[0].match > (found[0]?.match ?? 0) + 0.2) { found = [...best, ...found].slice(0, 10); past = true; }
  }
  found = ownFirst(found);
  // Nothing holds the whole topic: show what comes closest on its name, or its rarest word, and say so.
  let closest = "";
  if (!found.length && keys.length > 1) {
    const named = short(topic).split(/\s+/).filter((word) => /^[A-Z0-9]/.test(word) && words(word).size);
    const counts = (named.length && named.length < keys.length ? named : [...words(sides.length === 1 ? sides[0] : topic)]).map((word) => [word, fromTable(table, [stem([...words(word)][0])], span)]).filter(([, rows]) => rows.length).sort((a, b) => a[1].length - b[1].length);
    if (counts.length) { closest = counts[0][0]; found = rank(counts[0][1], closest, span, newest); closest = FULL[closest] ?? closest; }
  }
  const about = topic ? `on ${topic}` : "in the news";
  const during = /^(?:since|on|\d)/.test(window.label) ? window.label.replace(/^\d/, "from $&") : `for ${window.label}`;
  const base = { topic: topic || "top stories", window: past ? "all years" : window.label, as_of: `${new Date(Math.min(now, madeAt || now)).toISOString().slice(0, 16).replace("T", " ")} UTC`, sources: [...new Set(found.map(({ feed }) => feed))] };
  if (!found.length) return { ...base, headlines: [], urls: [], top_headline: null, answer: `I found no headlines ${about} ${during}.` };
  const say = ({ title, source, at, more }, i) => `"${title}" (${[source, new Date(at).toISOString().slice(0, 10)].filter(Boolean).join(", ")})${more && i === undefined ? `. ${more.replace(/([^.])\.$/, "$1")}` : ""}`;
  const lead = dated ? `NASA's closest headline on ${topic} is` : past ? `The best match on ${topic} is an older headline:` : closest ? `No headline ${during} names all of "${topic}". The closest, on ${closest}, is` : `The top headline ${about} ${during} is`;
  return {
    ...base, headlines: found.map(({ title, source }) => `${title}${source ? ` (${source})` : ""}`), urls: found.map(({ url }) => url), details: found.map(({ more }) => more ?? null).some(Boolean) ? found.map(({ more }) => more ?? null) : undefined, published: found.map(({ at }) => new Date(at).toISOString()), top_headline: found[0].title,
    answer: `${lead} ${say(found[0])}.${found.length > 1 ? ` Other headlines: ${found.slice(1, 6).map((one, i) => say(one, i)).join("; ")}.` : ""}`,
  };
}
