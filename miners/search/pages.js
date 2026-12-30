import { clean } from "../../lib/model.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";

const WIKI = "en.wikipedia.org";
const STOP = /\b(?:what|who|when|where|which|why|how|is|are|was|were|did|does|do|the|a|an|of|in|on|to|for|please|tell|me|find|search|look up|give|show|many|much|current(?:ly)?|latest|newest|recent|now|today|right|most|as of|about|web|online|information)\b/gi;
// Words of a question that an article's text need not hold.
const ASKING = /\b(?:happened|happens|tall|high|old|metres?|meters?|feet|kilomet(?:re|er)s?|won|wins|winner|hosted|founded|launched|invented|wrote|explain|summary|best way|way to|does it take|should|can|i|my|and|long|take|cost)\b/gi;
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

const tidyText = (text, max) => clean(text.replace(/\[\[File:[^\]]*\]*\s*/g, "").replace(/\s*\(\s*\)/g, "").replace(/\s*\([^()]*(?:[;ˈˌːɛəʊɪɑɔ]|-[A-Z]{2})[^()]*\)/, ""), max);

const roots = (text) => [...new Set(terms(text).toLowerCase().split(" ").filter((word) => word.length > 2).map((word) => word.replace(/(?:ing|ed|es|s|ies|y)$/, "")))];

const MEASURE = [
  [/\bhow (?:tall|high|deep|long|far|wide)\b(?! (?:does|did|will|is it safe|can|should|before))/i, /\d[\d,.]*\s*(?:m|metres?|meters?|km|kilomet\w+|ft|feet|miles?)\b/, /\belevation\b|\bheight\b|\bsea level\b|\btall(?:est)?\b|\bhighest\b|\blong(?:est)?\b|\blength\b|\bdeep(?:est)?\b|\bdepth\b|\bdistance\b/i],
  [/\bhow (?:long|much time) (?:does|did|will|can|should|before)\b/i, /\d+\s*(?:to \d+ )?(?:minutes?|hours?|days?|weeks?|months?|years?)\b/],
  [/\b(?:how many people|population)\b/i, /\d[\d,.]*\s*(?:million|billion|people|inhabitants)\b|\bpopulation of (?:about |over |around )?\d/i],
  [/\bwhen\b|\bwhat (?:year|date)\b/i, /\b(?:1\d|20)\d\d\b/],
  [/\bhow (?:many|much)\b/i, /\d/],
];

// The sentence in the pages that shares most words with the question. Null when none shares two that its title lacks.
export function bestSentence(pages, text) {
  const wanted = roots(text);
  // A question for a figure wants a sentence with one, next to its unit.
  const [, figure, near] = MEASURE.find(([asked]) => asked.test(text)) ?? [];
  let best = null;
  for (const [rank, { title, text: opening, passages: parts = [] }] of pages.slice(0, 3).entries()) {
    const named = title.toLowerCase();
    // A paragraph carries its section's name first and can be cut short at the end.
    const lines = [opening, ...parts.map((part) => part.replace(/^[^.:]{2,60}: (?=[A-Z])/, ""))].flatMap(sentences).filter((line) => /[.!?]["')\]]*$/.test(line));
    for (const line of lines) {
      const lower = line.toLowerCase();
      const score = wanted.filter((word) => lower.includes(word)).length + wanted.filter((word) => lower.includes(word) && !named.includes(word)).length - rank * (figure ? 2.5 : 0.5) + (figure?.test(line) ? 2 : 0) + (near?.test(line) ? 2 : 0);
      if (line.length > 30 && line.length < 500 && (!best || score > best.score)) best = { line: line.trim(), title, score };
    }
  }
  return best && best.score >= 2 ? best : null;
}

// Sentences, without a break inside "i.e.", "Dr." or an initial.
const sentences = (text) => text.split(/(?<!\b(?:Inc|Ltd|Co|Dr|Mr|Mrs|St|vs|No|lit|approx|ca|Sr|Jr|[A-Za-z]))(?<=[.!?]["')\]]*)\s+(?=["'(]?[\p{Lu}\d])/u);
const first = (text, count = 2) => sentences(text).filter((line, at) => at === 0 || /[.!?]["')\]]*$/.test(line)).slice(0, count).join(" ").trim();

// What a question asks for, and the lines of a facts box that hold it.
const BOX = [
  [/\b(?:how (?:tall|high)|height|elevation)\b/i, /^(?:elevation|height|architectural height|roof)\b/],
  [/\bhow long\b|\blength\b/i, /^length\b/],
  [/\bwho (?:is|leads|runs|heads)\b|\b(?:president|prime minister|ceo|chief executive|governor|king|queen|chair\w*|secretary[- ]general|mayor|head of)\b/i, /^(?:incumbent|leader name1?|key people|ceo|governor|mayor|director general)\b/],
  [/\bwho (?:wrote|directed|painted|composed|designed|invented|founded|created|made)\b/i, /^(?:author|writer|director|artist|composer|designer|inventor|founders?|creator|developer|manufacturer)\b/],
  [/\b(?:born|birthday|how old)\b/i, /^birth date\b/],
  [/\b(?:die|died|death)\b/i, /^death date\b/],
  [/\bwhen\b[^?]*\b(?:founded|established|started|created|built|opened|formed)\b/i, /^(?:founded|foundation|established|opened|opening|inception|formation|built)\b/],
  [/\b(?:headquarters?|headquartered|based|where is|located)\b/i, /^(?:hq location|headquarters|location|location city)\b/],
  [/\bwho won\b|\bwinners?\b/i, /^(?:winners?|champions?|awarded to|laureates?|presented to|won by|first place)\b/],
  [/\b(?:hosted|hosts?|held)\b/i, /^(?:host city|hosts?|host country|venue|location)\b/],
  [/\b(?:launched|launch date)\b/i, /^launch date\b/],
  [/\b(?:population|how many people)\b/i, /^population (?:estimate|total|census)\b/],
  [/\bcapital\b/i, /^capital\b/],
  [/\bcurrency\b/i, /^currency\b/],
];

export function boxFact({ title, facts = "" }, text) {
  const wanted = BOX.filter(([asked]) => asked.test(text)).map(([, field]) => field);
  const line = wanted.length ? facts.split("; ").find((one) => wanted.some((field) => field.test(one)) && !/\b(?:year|rank|ref|note)s?:/.test(one)) : null;
  const [, field, value] = line?.match(/^([^:]+): (.+)$/) ?? [];
  if (!value || value.length < 2) return null;
  const [, name, unit] = field.match(/^(.+?)(?: (m|ft|km|mi|km2))?$/);
  return `${title}: ${name.replace(/(?<=[a-z])\d+$/, "")} ${value.replace(/[;,. ]+$/, "")}${unit ? ` ${unit}` : ""}.`;
}

// Without the model: a line of the facts box, the sentence nearest the question, then the opening of the first page.
// Null when the first page has too little to do with the question.
export function closest(wiki, text) {
  const wanted = roots(text).filter((word) => !/^\d+$/.test(word));
  const about = `${wiki[0].title} ${wiki[0].text}`.toLowerCase();
  if (wanted.length && wanted.filter((word) => about.includes(word)).length < Math.min(2, wanted.length) && !bestSentence(wiki, text)) return null;
  const fact = boxFact(wiki[0], text);
  if (fact) return `${fact} ${first(wiki[0].text, 1)} (Wikipedia, "${wiki[0].title}")`;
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

// An article's wikitext as plain lines, with its section headings kept.
export function plainText(wikitext) {
  let text = wikitext.replace(/<!--[\s\S]*?-->/g, "").replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>/gi, "").replace(/\{\|[\s\S]*?\n\|\}/g, "")
    .replace(/\{\{(?:convert|cvt)\|([\d.,]+)\|([^|{}]+)[^{}]*\}\}/gi, "$1 $2").replace(/\{\{(?:lang|langx|transl)\|[^|{}]*\|([^|{}]*)[^{}]*\}\}/gi, "$1").replace(/\{\{(?:nowrap|small|nobr|circa|c\.)\|([^{}|]*)[^{}]*\}\}/gi, "$1");
  for (let turn = 0; turn < 8 && /\{\{[^{}]*\}\}/.test(text); turn += 1) text = text.replace(/\{\{[^{}]*\}\}/g, "");
  return text.replace(/\[\[(?:File|Image|Category):[^[\]]*(?:\[\[[^\]]*\]\][^[\]]*)*\]\]/gi, "").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\[https?:\S+ ([^\]]*)\]/g, "$1").replace(/'{2,}|<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/^[*#:;]+\s*/gm, "").replace(/\n{2,}/g, "\n").trim();
}

// The page whose title fits the question best. A year that wasn't asked about, or a bare list, counts against it.
export function fitting(pages, text) {
  const wanted = roots(text.replace(/\b(?:country|city|year|person|company|name|number|place|day|date)\b/gi, " "));
  const lower = text.toLowerCase();
  const weigh = (word) => (/\d/.test(word) && !/^\d+$/.test(word) ? 3 : 1);
  const fit = ({ title, text: opening = "" }, at) => {
    const named = title.toLowerCase();
    const start = opening.slice(0, 400).toLowerCase();
    const hits = wanted.filter((word) => named.includes(word));
    const told = wanted.filter((word) => !named.includes(word) && start.includes(word)).reduce((sum, word) => sum + weigh(word) / 2, 0);
    const missed = wanted.filter((word) => weigh(word) > 1 && !named.includes(word) && !start.includes(word)).length * 2;
    const years = (title.match(/\b(?:19|20)\d\d\b/g) ?? []).filter((year) => !text.includes(year)).length;
    const list = /^(?:List of|Outline of|Index of|Timeline of)/.test(title) && !/\b(?:list|timeline)\b/i.test(text) ? 0.8 : 0;
    // Of two titles that fit, the one with less besides is the subject itself.
    const besides = hits.length ? (named.match(/[\p{L}]{3,}/gu) ?? []).filter((word) => !lower.includes(word.replace(/(?:es|s)$/, "")) && !/^(?:the|and|for)$/.test(word)).length * 0.5 : 0;
    return hits.reduce((sum, word) => sum + weigh(word), 0) + told - missed - (missed ? 0 : years) - list - besides - at * 0.4;
  };
  return pages.map((one, at) => ({ one, fit: fit(one, at) })).sort((a, b) => b.fit - a.fit).map(({ one }) => one);
}

export async function encyclopedia(text) {
  const query = new URLSearchParams({ action: "query", format: "json", generator: "search", gsrsearch: terms(text).replace(ASKING, " ").replace(/\s+/g, " ").trim() || terms(text), gsrlimit: "4", prop: "extracts|info|revisions", inprop: "url", explaintext: "1", exintro: "1", exlimit: "4", rvprop: "timestamp", redirects: "1" });
  const { data } = await whenFree(() => fetchJson(`https://${WIKI}/w/api.php?${query}`, { hosts: [WIKI], name: "Wikipedia", timeoutMs: 7000, cf: edgeCache(1800) }), [1500, 4000, 8000, 10_000]);
  const pages = Object.values(data?.query?.pages ?? {}).sort((a, b) => a.index - b.index).map(({ title, extract, canonicalurl, revisions }) => ({ title: clean(title, 120), text: tidyText(extract ?? "", 1200), url: canonicalurl ?? null, date: revisions?.[0]?.timestamp?.slice(0, 10) ?? null })).filter(({ text: body }) => body.length > 40);
  const ranked = fitting(pages, text);
  const [top] = ranked;
  if (top) {
    // One more call brings the whole article, for its facts box and the paragraphs that fit.
    const wikitext = await whenFree(() => fetchJson(`https://${WIKI}/w/api.php?${new URLSearchParams({ action: "parse", page: top.title, prop: "wikitext", format: "json", formatversion: "2", redirects: "1" })}`, { hosts: [WIKI], name: "Wikipedia", timeoutMs: 7000, maxBytes: 3_000_000, cf: edgeCache(1800) }), [700, 2000]).then(({ data: page }) => page?.parse?.wikitext ?? "").catch(() => "");
    top.facts = factsBox(wikitext);
    const body = wikitext.search(/^==[^=]/m);
    top.passages = body > 0 ? passages(plainText(wikitext.slice(body)), text) : [];
  }
  return ranked;
}

// Pages that people posted and voted on, found by title and address.
export async function posted(text) {
  const { data } = await fetchJson(`https://hn.algolia.com/api/v1/search?${new URLSearchParams({ query: terms(text), tags: "story", hitsPerPage: "6", numericFilters: "points>5" })}`, { hosts: ["hn.algolia.com"], name: "Hacker News", timeoutMs: 6000, cf: edgeCache(1800) });
  return (data?.hits ?? []).filter(({ title, url }) => title && /^https:/.test(url ?? "")).slice(0, 4).map(({ title, url, created_at: at }) => ({ title: clean(title, 160), url: url.slice(0, 500), date: at?.slice(0, 10) ?? null }));
}
