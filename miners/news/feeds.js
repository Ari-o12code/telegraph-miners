import { edgeCache, fetchJson } from "../../lib/upstream.js";
import { DAY_MS } from "../../lib/dates.js";
import { OUTLETS } from "./outlets.js";
import { BASE, FACTS, TITLES } from "./recent.js";

const MINUTE = 60_000;
const DOMAINS = Object.keys(OUTLETS);
const letter = (mark) => (mark >= "a" && mark <= "z") || (mark >= "0" && mark <= "9");

export function makeTable(base, titles, facts) {
  const starts = [];
  if (titles) for (let at = 0; at >= 0; at = titles.indexOf("\n", at) + 1 || -1) starts.push(at);
  return { base, titles, lower: titles.toLowerCase(), starts, facts: facts ? facts.split("\n") : [], madeAt: base * MINUTE, oldest: base * MINUTE - 7 * DAY_MS };
}
export const TABLE = makeTable(BASE, TITLES, FACTS);

function item({ base, titles, starts, facts }, line) {
  const [title, tags] = titles.slice(starts[line], (starts[line + 1] ?? titles.length + 1) - 1).split("|");
  const [age, outlet, heat, path] = facts[line].split("|");
  const domain = DOMAINS[parseInt(outlet, 36)];
  const [source, weight] = OUTLETS[domain];
  return { title, tags, source, weight, heat: parseInt(heat, 36), at: (base - parseInt(age, 36)) * MINUTE, url: `https://${path.startsWith("/") ? domain + path : path}`, feed: "GDELT" };
}

function lineAt(starts, at) {
  let [low, high] = [0, starts.length - 1];
  while (low < high) { const middle = (low + high + 1) >> 1; if (starts[middle] <= at) low = middle; else high = middle - 1; }
  return low;
}

// Rows that hold at least half of the words, or all of one or two, best match first. With no words, the stories most outlets ran.
export function fromTable(table, words, { from, to }, loose = false) {
  const { base, lower, starts, facts } = table;
  const within = ({ at }) => at >= from && at <= to;
  if (!words.length) {
    const lines = [];
    for (let line = 0; line < facts.length; line += 1) {
      const [age, , heat] = facts[line].split("|", 3);
      if ((base - parseInt(age, 36)) * MINUTE < from) break;
      if (parseInt(heat, 36) >= 6) lines.push(line);
    }
    return lines.map((line) => item(table, line)).filter(within).sort((a, b) => b.heat - a.heat).slice(0, 400);
  }
  const hits = new Map();
  for (const word of words) {
    let last = -1;
    for (let at = lower.indexOf(word); at >= 0; at = lower.indexOf(word, at + word.length)) {
      if (letter(lower[at - 1]) || (word.length < 4 && letter(lower[at + word.length]))) continue;
      const line = lineAt(starts, at);
      if (line === last) continue;
      last = line;
      hits.set(line, (hits.get(line) ?? 0) + 1);
    }
  }
  const need = loose ? 1 : words.length < 3 ? words.length : Math.ceil(words.length / 2);
  return [...hits].filter(([, count]) => count >= need).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 1500).map(([line]) => item(table, line)).filter(within);
}

// Wikipedia's page of the day's events, for days before the table or as a second view of the top stories.
export async function events(day) {
  const [year, month, date] = [day.getUTCFullYear(), day.toLocaleString("en", { month: "long", timeZone: "UTC" }), day.getUTCDate()];
  const { data } = await fetchJson(`https://en.wikipedia.org/w/api.php?${new URLSearchParams({ action: "parse", page: `Portal:Current_events/${year}_${month}_${date}`, prop: "wikitext", format: "json", formatversion: "2" })}`, { hosts: ["en.wikipedia.org"], name: "Wikipedia", timeoutMs: 7000, cf: edgeCache(Date.now() - day.getTime() > 3 * DAY_MS ? 604_800 : 1800) });
  return readEvents(data?.parse?.wikitext ?? "", Date.UTC(year, day.getUTCMonth(), date, 12));
}

export function readEvents(text, at) {
  return text.split("\n").filter((line) => /^\*+/.test(line) && /\[https?:/.test(line)).map((line) => {
    const [, url, source] = line.match(/\[(https?:\/\/[^\s\]]+)\s+\(?'*\(?([^)\]']*)/) ?? [];
    const title = line.replace(/\[https?:[^\]]*\]/g, "").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\{\{[^}]*\}\}|<[^>]*>|'''?/g, "").replace(/^\*+\s*/, "").replace(/\s*[\u2013-\u2015]\s*/g, ", ").replace(/\s+/g, " ").trim().replace(/\.$/, "").slice(0, 240);
    return { title, source: (source ?? "").trim().slice(0, 60), weight: 3, heat: 12, at, url, feed: "Wikipedia current events" };
  }).filter(({ title, url }) => url && title.length > 25);
}

// NASA's own news, all years, with the first lines of each story.
export async function nasa(topic) {
  const { data } = await fetchJson(`https://www.nasa.gov/wp-json/wp/v2/posts?${new URLSearchParams({ search: topic, per_page: "10", _fields: "title,link,date_gmt,excerpt" })}`, { hosts: ["www.nasa.gov"], name: "NASA", timeoutMs: 8000, maxBytes: 200_000, cf: edgeCache(3600) });
  const clean = (text) => String(text ?? "").replace(/<[^>]*>/g, "").replace(/&#(\d{2,5});/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&nbsp;/g, " ").replace(/\s*\[(?:&hellip;|\u2026)\]|&hellip;/g, "...").replace(/&amp;/g, "&").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, "\u201d").replace(/\s+/g, " ").trim();
  return (Array.isArray(data) ? data : []).filter(({ link }) => /^https:\/\/www\.nasa\.gov\//.test(link ?? "")).map((post) => ({
    title: clean(post.title?.rendered).slice(0, 240), more: clean(post.excerpt?.rendered).slice(0, 400), source: "NASA", weight: 3, heat: 4, at: Date.parse(`${post.date_gmt}Z`), url: post.link, feed: "NASA",
  })).filter(({ title, at }) => title.length > 10 && at > 0);
}

// Hacker News, for technology topics the outlets barely cover.
export async function hackerNews(topic, { from, to }, points = 3) {
  const { data } = await fetchJson(`https://hn.algolia.com/api/v1/search?${new URLSearchParams({ query: topic, tags: "story", hitsPerPage: "20", numericFilters: `created_at_i>${Math.floor(from / 1000)},created_at_i<${Math.ceil(to / 1000)},points>${points}` })}`, { hosts: ["hn.algolia.com"], name: "Hacker News", timeoutMs: 6000, cf: edgeCache(900) });
  return readHits(data);
}

// Every Hacker News story on a topic between two dates, newest first, with how many there are in all.
export async function hackerNewsArchive(topic, { from, to }) {
  const { data } = await fetchJson(`https://hn.algolia.com/api/v1/search_by_date?${new URLSearchParams({ query: topic, tags: "story", hitsPerPage: "100", numericFilters: `created_at_i>=${Math.floor(from / 1000)},created_at_i<=${Math.floor(to / 1000)}` })}`, { hosts: ["hn.algolia.com"], name: "Hacker News", timeoutMs: 8000, cf: edgeCache(3600) });
  return { total: Number(data?.nbHits) || 0, items: readHits(data) };
}

function readHits(data) {
  return (data?.hits ?? []).filter(({ title }) => title).map((hit) => ({ ...hit, url: /^https?:/.test(hit.url ?? "") ? hit.url : `https://news.ycombinator.com/item?id=${hit.objectID}` })).map(({ title, url, created_at_i: made, points }) => ({ title: title.replace(/\s*[\u2013-\u2015]\s*/g, ", ").slice(0, 200), source: new URL(url).hostname.replace(/^www\./, ""), weight: 1, heat: Math.min(10, Math.floor((points ?? 0) / 40)), at: made * 1000, url: url.slice(0, 600), feed: "Hacker News" }));
}
