import { clean } from "../../lib/model.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";

const WIKI = "en.wikipedia.org";
const STOP = /\b(?:what|who|when|where|which|why|how|is|are|was|were|did|does|do|the|a|an|of|in|on|to|for|please|tell|me|find|search|look up|give|show|many|much|current(?:ly)?|latest|newest|recent|now|today|right|most|as of|about|web|online|information)\b/gi;
export const terms = (text) => text.replace(/['’]s\b/g, "").replace(/["'?!.,:;()]/g, " ").replace(STOP, " ").replace(/\s+/g, " ").trim().slice(0, 200) || text.slice(0, 200);

// The facts box at the top of an article, as "field: value" lines.
export function factsBox(wikitext) {
  const start = wikitext.search(/\{\{\s*infobox/i);
  if (start < 0) return "";
  let depth = 0;
  let end = start;
  for (; end < wikitext.length; end += 1) {
    if (wikitext.startsWith("{{", end)) { depth += 1; end += 1; } else if (wikitext.startsWith("}}", end)) { depth -= 1; end += 1; if (!depth) break; }
  }
  const box = wikitext.slice(start, end).replace(/<!--[\s\S]*?-->/g, "").replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>/gi, "").replace(/\{\{(?:start date(?: and age)?|end date|birth date(?: and age)?|release date(?: and age)?)\|(?:[a-z]+=\w+\|)*(\d{4})\|(\d{1,2})\|(\d{1,2})[^}]*\}\}/gi, "$1-$2-$3").replace(/\{\{(?:url|nowrap|small|nobr)\|([^{}|]*)[^{}]*\}\}/gi, "$1").replace(/\{\{(?:unbulleted list|plainlist|ubl|flatlist|hlist)\|?([^{}]*)\}\}/gi, "$1").replace(/\{\{[^{}]*\}\}/g, " ").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\[https?:\S+ ([^\]]*)\]/g, "$1").replace(/'{2,}|<[^>]*>/g, " ");
  const skip = /^(?:image|logo|caption|alt|map|coordinates|website|url|signature|footnotes?|embed|module|width|size|flag|coat)/i;
  return box.split(/\n\s*\|/).slice(1).map((line) => line.split("=")).filter(([field, ...value]) => value.join("=").trim() && !skip.test(field.trim())).map(([field, ...value]) => `${field.trim().replace(/_/g, " ")}: ${clean(value.join("="), 140)}`).filter((line) => !/: $/.test(line)).join("; ").slice(0, 1500);
}

const tidyText = (text, max) => clean(text.replace(/\[\[File:[^\]]*\]*\s*/g, "").replace(/\s*\([^()]*(?:[;ˈˌːɛəʊɪɑɔ]|-[A-Z]{2})[^()]*\)/, ""), max);

const roots = (text) => [...new Set(terms(text).toLowerCase().split(" ").filter((word) => word.length > 2).map((word) => word.replace(/(?:ing|ed|es|s|ies|y)$/, "")))];

// The sentence in the pages that shares most words with the question. Null when none shares two that its title lacks.
export function bestSentence(pages, text) {
  const wanted = roots(text);
  let best = null;
  for (const [rank, { title, text: opening, passages: parts = [] }] of pages.slice(0, 3).entries()) {
    const named = title.toLowerCase();
    // A paragraph carries its section's name first and can be cut short at the end.
    const lines = [opening, ...parts.map((part) => part.replace(/^[^.:]{2,60}: (?=[A-Z])/, ""))].flatMap((part) => part.split(/(?<=[.!?])\s+(?=[A-Z])/)).filter((line) => /[.!?]["')\]]*$/.test(line));
    for (const line of lines) {
      const lower = line.toLowerCase();
      const score = wanted.filter((word) => lower.includes(word)).length + wanted.filter((word) => lower.includes(word) && !named.includes(word)).length - rank * 0.5;
      if (line.length > 30 && line.length < 500 && (!best || score > best.score)) best = { line: line.trim(), title, score };
    }
  }
  return best && best.score >= 2 ? best : null;
}

const first = (text, count = 2) => (text.match(/[^.!?]+(?:[.!?](?=\s|$)|$)(?:(?<=\b(?:Inc|Ltd|Co|Dr|Mr|St|U\.S)\.)[^.!?]*[.!?])?/g) ?? [text]).slice(0, count).join("").trim();

// Without the model: the sentence nearest the question, then the opening of the first page.
export function closest(wiki, text) {
  const best = bestSentence(wiki, text);
  const opening = `${first(wiki[0].text)} (Wikipedia, "${wiki[0].title}")`;
  return !best || opening.includes(best.line) ? opening : `${best.line} (Wikipedia, "${best.title}") ${first(wiki[0].text, 1)}`;
}

// The paragraphs of an article that share most words with the question, in their own order.
export function passages(article, text, count = 3) {
  const wanted = roots(text);
  let section = "";
  const scored = article.split("\n").map((line, at) => {
    const heading = line.match(/^=+\s*(.*?)\s*=+$/)?.[1];
    if (heading) section = heading;
    const lower = `${section} ${line}`.toLowerCase();
    return { at, line: section ? `${section}: ${line}` : line, score: heading || line.length < 60 ? 0 : wanted.reduce((sum, word) => sum + (lower.includes(word) ? (/^20\d\d$/.test(word) ? 1.5 : 1) : 0), 0) };
  });
  return scored.filter(({ score }) => score > 1).sort((a, b) => b.score - a.score || a.at - b.at).slice(0, count).sort((a, b) => a.at - b.at).map(({ line }) => clean(line, 900));
}

// An article's text after its opening.
async function article(title) {
  const query = new URLSearchParams({ action: "query", titles: title, prop: "extracts", explaintext: "1", format: "json", formatversion: "2", redirects: "1" });
  const { data } = await whenFree(() => fetchJson(`https://${WIKI}/w/api.php?${query}`, { hosts: [WIKI], name: "Wikipedia", timeoutMs: 6000, cf: edgeCache(1800) }), [700, 2000]);
  return (data?.query?.pages?.[0]?.extract ?? "").split("\n\n\n").slice(1).join("\n");
}

export async function encyclopedia(text) {
  const query = new URLSearchParams({ action: "query", format: "json", generator: "search", gsrsearch: terms(text), gsrlimit: "4", prop: "extracts|info|revisions", inprop: "url", explaintext: "1", exintro: "1", exlimit: "4", rvprop: "timestamp", redirects: "1" });
  const { data } = await whenFree(() => fetchJson(`https://${WIKI}/w/api.php?${query}`, { hosts: [WIKI], name: "Wikipedia", timeoutMs: 7000, cf: edgeCache(1800) }), [700, 2000, 4000]);
  const pages = Object.values(data?.query?.pages ?? {}).sort((a, b) => a.index - b.index).map(({ title, extract, canonicalurl, revisions }) => ({ title: clean(title, 120), text: tidyText(extract ?? "", 1200), url: canonicalurl ?? null, date: revisions?.[0]?.timestamp?.slice(0, 10) ?? null })).filter(({ text: body }) => body.length > 40);
  if (pages.length) {
    const box = await whenFree(() => fetchJson(`https://${WIKI}/w/api.php?${new URLSearchParams({ action: "parse", page: pages[0].title, prop: "wikitext", section: "0", format: "json", formatversion: "2", redirects: "1" })}`, { hosts: [WIKI], name: "Wikipedia", timeoutMs: 5000, cf: edgeCache(1800) }), [700, 2000]).then(({ data: page }) => factsBox(page?.parse?.wikitext ?? "")).catch(() => "");
    pages[0].facts = box;
    await Promise.all(pages.slice(0, 2).map(async (one, at) => { one.passages = await article(one.title).then((body) => passages(body, text, at ? 2 : 3)).catch(() => []); }));
  }
  return pages;
}

// Pages that people posted and voted on, found by title and address.
export async function posted(text) {
  const { data } = await fetchJson(`https://hn.algolia.com/api/v1/search?${new URLSearchParams({ query: terms(text), tags: "story", hitsPerPage: "6", numericFilters: "points>5" })}`, { hosts: ["hn.algolia.com"], name: "Hacker News", timeoutMs: 6000, cf: edgeCache(1800) });
  return (data?.hits ?? []).filter(({ title, url }) => title && /^https:/.test(url ?? "")).slice(0, 4).map(({ title, url, created_at: at }) => ({ title: clean(title, 160), url: url.slice(0, 500), date: at?.slice(0, 10) ?? null }));
}
