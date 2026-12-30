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
  const box = wikitext.slice(start, end).replace(/<!--[\s\S]*?-->/g, "").replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>/gi, "").replace(/\{\{(?:start date(?: and age)?|end date|birth date(?: and age)?|release date(?: and age)?)\|(?:[a-z]+=\w+\|)*(\d{4})\|(\d{1,2})\|(\d{1,2})[^}]*\}\}/gi, "$1-$2-$3").replace(/\{\{(?:url|nowrap|small|nobr)\|([^{}|]*)[^{}]*\}\}/gi, "$1").replace(/\{\{\s*(?:unbulleted list|plainlist|plain list|ubl|ubli|flatlist|hlist|idp|indented plainlist)\s*\|?([^{}]*)\}\}/gi, (_, list) => ` ${list.replace(/\n\s*[|*]+/g, " * ").replace(/\n/g, " ")} `).replace(/\{\{[^{}]*\}\}/g, " ").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\[https?:\S+ ([^\]]*)\]/g, "$1").replace(/'{2,}|<[^>]*>/g, " ");
  const skip = /^(?:image|logo|caption|alt|map|coordinates|website|url|signature|footnotes?|embed|module|width|size|flag|coat)/i;
  return box.split(/\n\s*\|/).slice(1).map((line) => line.split("=")).filter(([field, ...value]) => value.join("=").trim() && !skip.test(field.trim())).map(([field, ...value]) => `${field.trim().replace(/_/g, " ")}: ${clean(value.join("="), /^key[ _]people$/.test(field.trim()) ? 320 : 140)}`).filter((line) => !/: $/.test(line)).join("; ").slice(0, 1500);
}

const tidyText = (text, max) => clean(text.replace(/\[\[File:[^\]]*\]*\s*/g, "").replace(/\s*\(\s*\)/g, "").replace(/\s*\([^()]*(?:[;ˈˌːɛəʊɪɑɔ]|-[A-Z]{2})[^()]*\)/, ""), max);

const roots = (text) => [...new Set(terms(text).toLowerCase().split(" ").filter((word) => word.length > 2).map((word) => word.replace(/(?:ing|ed|es|s|ies|y)$/, "")))];

const WON = /\b(?:who|which (?:team|country|side|club|party|film|player)) (?:won|wins)\b|\bwinner\b/i;
const MEASURE = [
  [/\bhow (?:tall|high|deep|long|far|wide)\b(?! (?:does|did|will|is it safe|can|should|before))/i, /\d[\d,.]*\s*(?:m|metres?|meters?|km|kilomet\w+|ft|feet|miles?)\b/, /\belevation\b|\bheight\b|\bsea level\b|\btall(?:est)?\b|\bhighest\b|\blong(?:est)?\b|\blength\b|\bdeep(?:est)?\b|\bdepth\b|\bdistance\b/i],
  [/\bhow (?:long|much time) (?:does|did|will|can|should|before)\b/i, /\d+\s*(?:to \d+ )?(?:minutes?|hours?|days?|weeks?|months?|years?)\b/],
  [/\b(?:how many people|population)\b/i, /\d[\d,.]*\s*(?:million|billion|people|inhabitants)\b|\bpopulation of (?:about |over |around )?\d/i],
  [/\bwhen\b|\bwhat (?:year|date)\b/i, /\b(?:1\d|20)\d\d\b/, /\b(?:founded|established|created|formed|launched|opened|born|died|built|completed|signed|began|started|released|discovered|invented)\s+(?:on |in |by )?/i],
  [WON, /\bdefeat\w*|\bbeat\b|\bwon\b|\bchampions?\b|\bvictory\b/i, /\b\d+\s?[-–]\s?\d+\b|\bdefeated\b|\bbeat\b/i],
  [/\bhow (?:many|much)\b/i, /\d/],
];

// Claims about people's private lives or alleged crimes are never quoted unless asked for.
const GOSSIP = /\b(?:affairs? with|alleg\w+|accus\w+|arrest\w*|scandal\w*|divorc\w+|sexual\w*|assault\w*|suspect\w*|lawsuits?|convict\w*|mistress|spy|espionage)\b/i;

// The sentence in the pages that shares most words with the question. Null when none shares two that its title lacks.
export function bestSentence(pages, text) {
  const wanted = roots(text);
  // A question for a figure wants a sentence with one, next to its unit.
  const [, figure, near] = MEASURE.find(([asked]) => asked.test(text)) ?? [];
  let best = null;
  for (const [rank, { title, text: opening, passages: parts = [] }] of pages.slice(0, 3).entries()) {
    const named = title.toLowerCase();
    // A paragraph carries its section's name first and can be cut short at the end.
    const whole = (line) => /[.!?]["')\]]*$/.test(line);
    const opens = sentences(opening).filter(whole);
    const lines = [...opens, ...parts.map((part) => part.replace(/^[^.:]{2,60}: (?=[A-Z])/, "")).flatMap(sentences).filter(whole)];
    for (const [at, line] of lines.entries()) {
      if (GOSSIP.test(line) && !GOSSIP.test(text)) continue;
      const lower = line.toLowerCase();
      const score = wanted.filter((word) => lower.includes(word)).length + wanted.filter((word) => lower.includes(word) && !named.includes(word)).length - rank * (figure ? 2.5 : 0.5) + (figure?.test(line) ? 2 : 0) + (near?.test(line) ? 2 : 0) - (figure && /\b(?:without|would (?:be|have)|if)\b/i.test(line) ? 3 : 0) + (at < opens.length ? (WON.test(text) ? 4 : 1) : 0);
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
  [/\b(?:how (?:tall|high)|height|elevation)\b/i, /^(?:elevation|height|architectural(?: height)?|roof|tip)(?: (?:m|ft))?:/],
  [/\bhow long\b|\blength\b/i, /^length\b/],
  [/\bwho (?:is|leads|runs|heads)\b|\b(?:president|prime minister|ceo|chief executive|governor|king|queen|chair\w*|secretary[- ]general|mayor|head of)\b/i, /^(?:incumbent|leader name1?|key people|ceo|governor|mayor|director general)\b/],
  [/\bwho (?:wrote|directed|painted|composed|designed|invented|founded|created|made)\b/i, /^(?:author|writer|director|artist|composer|designer|inventor|founders?|creator|developer|manufacturer)\b/],
  [/\b(?:who|which (?:company|firm|maker)) (?:makes|builds|manufactures|made|built)\b/i, /^(?:manufacturer|developer|maker|producer)\b/],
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
  const lines = facts.split("; ").filter((one) => !/\b(?:year|rank|ref|note)s?:/.test(one));
  // A question in two parts, such as who and when, gets a line for each.
  const held = [...new Set(wanted.map((field) => lines.find((one) => field.test(one))).filter(Boolean))].slice(0, 2).map((line) => {
    const [, field, value] = line.match(/^([^:]+): (.+)$/) ?? [];
    if (!value || value.length < 2) return null;
    const [, name, unit] = field.match(/^(.+?)(?: (m|ft|km|mi|km2))?$/);
    return `${name.replace(/(?<=[a-z])\d+$/, "")} ${value.replace(/[;,. ]+$/, "")}${unit ? ` ${unit}` : ""}`;
  }).filter(Boolean);
  return held.length ? `${title}: ${held.join("; ")}.` : null;
}

// Without the model: a line of the facts box, the sentence nearest the question, then the opening of the first page.
// Null when the first page has too little to do with the question.
export function closest(wiki, text) {
  const wanted = roots(text).filter((word) => !/^\d+$/.test(word));
  const about = `${wiki[0].title} ${wiki[0].text}`.toLowerCase();
  if (wanted.length && wanted.filter((word) => about.includes(word)).length < Math.min(2, wanted.length) && !bestSentence(wiki, text)) return null;
  const fact = (MOST.test(text) && wiki[0].leads) || boxFact(wiki[0], text);
  if (fact) return `${fact} ${first(wiki[0].text, 1)} (Wikipedia, "${wiki[0].title}")`;
  const opening = `${first(wiki[0].text)} (Wikipedia, "${wiki[0].title}")`;
  // Two things set side by side: the opening of each one's own page.
  const [, , one, other] = text.match(/\b(difference between|compare|differ)\s+(.{2,40}?)\s+(?:and|with|to|from|vs\.?)\s+(.{2,40}?)[?.!]*$/i) ?? text.match(/^()()(.{2,40}?)\s+(?:vs\.?|versus)\s+(.{2,40}?)[?.!]*$/i)?.map((part, at) => (at === 2 ? "" : part)) ?? [];
  if (one && other) {
    const page = (name) => wiki.find(({ title }) => title.toLowerCase().includes(name.toLowerCase())) ?? wiki.find(({ title }) => (title.match(/\b[A-Z]/g) ?? []).join("") === name.toUpperCase());
    const [left, right] = [page(one), page(other)];
    if (left && right && left !== right) return `${first(left.text, 1)} ${first(right.text, 1)} (Wikipedia, "${left.title}" and "${right.title}")`;
  }
  // The first page alone: a sentence from another page shares words more often than it answers.
  const rest = wanted.filter((word) => !wiki[0].title.toLowerCase().includes(word));
  const start = first(wiki[0].text).toLowerCase();
  const role = /\b(?:who (?:is|are)|ceo|chief executive)\b/i.test(text);
  if (!rest.length || role || (rest.every((word) => start.includes(word)) && !MEASURE.some(([asked]) => asked.test(text)))) return opening;
  const best = bestSentence(wiki.slice(0, 1), text);
  if (best && rest.filter((word) => best.line.toLowerCase().includes(word)).length < rest.length / 2 && !MEASURE.some(([asked, figure]) => asked.test(text) && figure.test(best.line))) return opening;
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
  let text = wikitext.replace(/<br\s*\/?>/gi, " ").replace(/<!--[\s\S]*?-->/g, "").replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>/gi, "").replace(/\{\|[\s\S]*?\n\|\}/g, "")
    .replace(/\{\{(?:convert|cvt)\|([\d.,]+)\|([^|{}]+)[^{}]*\}\}/gi, "$1 $2").replace(/\{\{(?:lang|langx|transl)\|[^|{}]*\|([^|{}]*)[^{}]*\}\}/gi, "$1").replace(/\{\{(?:nowrap|small|nobr|circa|c\.)\|([^{}|]*)[^{}]*\}\}/gi, "$1");
  for (let turn = 0; turn < 8 && /\{\{[^{}]*\}\}/.test(text); turn += 1) text = text.replace(/\{\{[^{}]*\}\}/g, "");
  return text.replace(/\[\[(?:File|Image|Category):[^[\]]*(?:\[\[[^\]]*\]\][^[\]]*)*\]\]/gi, "").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\[https?:\S+ ([^\]]*)\]/g, "$1").replace(/'{2,}|<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/^[*#:;]+\s*/gm, "").replace(/\n{2,}/g, "\n").trim();
}

const MOST = /\b(?:tall|high|larg|bigg|long|deep|old|rich|fast|heavi|small|short|bus)est\b|\bmost (?:populous|populated|expensive|visited|valuable)\b/i;

// The row that leads an article's first ranked table, as "heading: value" pairs. Null when there is no such table.
export function leadingRow(wikitext) {
  for (const [table] of wikitext.matchAll(/\{\|[^\n]*wikitable[\s\S]*?\n\|\}/g)) {
    const rows = table.replace(/\n\|\}$/, "").split(/\n\|-[^\n]*/).slice(0, 6);
    const cells = (row, mark) => row.split(mark === "!" ? /\n!|!!/ : /\n[|!](?![}+-])|\|\||(?<=\n![^\n]*)!!/).slice(1).map((cell) => plainText(cell.replace(/^\s*(?:(?:style|scope|class|data-[\w-]+|align|colspan|rowspan|width|bgcolor)\s*=\s*"?[^|"]*"?\s*)+\|/i, "")).replace(/\s+/g, " ").trim());
    const heads = rows.map((row) => cells(row, "!")).find((found) => found.length >= 3);
    if (!heads || !/^(?:rank|no\.?|#|position)/i.test(heads[0])) continue;
    const row = rows.slice(1).map((one) => cells(one, "|")).find((found) => found.length >= 3 && /^1\b/.test(found[0]));
    if (!row) continue;
    const pairs = heads.map((head, at) => [head, row[at]]).slice(1).filter(([head, value]) => head && value && value.length < 80 && !/image|photo|ref|notes?/i.test(head)).slice(0, 5);
    if (pairs.length >= 2) return pairs;
  }
  return null;
}

// The page whose title fits the question best. A year that wasn't asked about, or a bare list, counts against it.
export function fitting(pages, text) {
  const wanted = roots(text.replace(/\b(?:country|city|year|person|company|name|number|place|day|date)\b/gi, " "));
  const lower = text.toLowerCase();
  // What comes after the last "of" or "in" is the subject: "the boiling point of ethanol".
  // A statement names its subject first.
  const asks = /\?\s*$|^\W*(?:who|what|when|where|which|why|how|is|are|was|were|do|does|did|can)\b/i.test(text);
  const subject = !asks ? lower.match(/^(.{3,60}?)\s(?:is|are|was|were|has|have|had|fell|died|became|cures?|causes?|uses?)\s/)?.[1] ?? "" : lower.match(/\b(?:of|in|for|from)\s+(?:the\s+)?((?:[\p{L}'-]+\s?){1,3})\W*$/u)?.[1] ?? "";
  const weigh = (word) => (/\d/.test(word) && !/^\d+$/.test(word) ? 3 : subject.includes(word) ? 1.7 : 1);
  const short = text.match(/\b[A-Z]{2,6}\b/g) ?? [];
  const fit = ({ title, text: opening = "" }, at) => {
    const initials = (title.match(/\b[A-Z]/g) ?? []).join("");
    const spelled = short.filter((word) => !title.includes(word) && initials.includes(word)).length;
    const named = title.toLowerCase();
    const start = opening.slice(0, 400).toLowerCase();
    const hits = wanted.filter((word) => named.includes(word));
    const told = wanted.filter((word) => !named.includes(word) && start.includes(word)).reduce((sum, word) => sum + weigh(word) / 2, 0);
    const missed = wanted.filter((word) => weigh(word) === 3 && !named.includes(word) && !start.includes(word)).length * 2;
    const years = (title.match(/\b(?:19|20)\d\d\b/g) ?? []).filter((year) => !text.includes(year)).length;
    const behind = MOST.test(text) && /\b(?:second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d+th)[- ](?:largest|biggest|highest|tallest|longest|deepest|most)\b/i.test(start) ? 1.5 : 0;
    const list = /^(?:List of|Outline of|Index of|Timeline of)/.test(title) && !/\b(?:list|timeline)\b/i.test(text) && !MOST.test(text) ? 0.8 : 0;
    // Of two titles that fit, the one with less besides is the subject itself.
    const besides = hits.length ? (named.match(/[\p{L}]{3,}/gu) ?? []).filter((word) => !lower.includes(word.replace(/(?:es|s)$/, "")) && !/^(?:the|and|for|list)$/.test(word)).length * 0.5 : 0;
    // A page named exactly for the subject, and one whose title shares nothing with the question.
    const exact = subject && named === subject.trim() ? 1.2 : 0;
    const stranger = hits.length || spelled ? 0 : 1;
    return exact - stranger + hits.reduce((sum, word) => sum + weigh(word), 0) + told + spelled - missed - (missed ? 0 : years) - list - behind - besides - at * 0.4;
  };
  return pages.map((one, at) => ({ one, fit: fit(one, at) })).sort((a, b) => b.fit - a.fit).map(({ one }) => one);
}

export async function encyclopedia(text) {
  const query = new URLSearchParams({ action: "query", format: "json", generator: "search", gsrsearch: terms(text).replace(ASKING, " ").replace(/\s+/g, " ").trim() || terms(text), gsrlimit: "6", prop: "extracts|info|revisions", inprop: "url", explaintext: "1", exintro: "1", exlimit: "6", rvprop: "timestamp", redirects: "1" });
  const { data } = await whenFree(() => fetchJson(`https://${WIKI}/w/api.php?${query}`, { hosts: [WIKI], name: "Wikipedia", timeoutMs: 7000, cf: edgeCache(1800) }), [1500, 4000, 8000, 10_000]);
  const pages = Object.values(data?.query?.pages ?? {}).sort((a, b) => a.index - b.index).map(({ title, extract, canonicalurl, revisions }) => ({ title: clean(title, 120), text: tidyText(extract ?? "", 1200), url: canonicalurl ?? null, date: revisions?.[0]?.timestamp?.slice(0, 10) ?? null })).filter(({ text: body }) => body.length > 40);
  const ranked = fitting(pages, text);
  const [top] = ranked;
  if (top) {
    // One more call brings the whole article, for its facts box and the paragraphs that fit.
    const wikitext = await whenFree(() => fetchJson(`https://${WIKI}/w/api.php?${new URLSearchParams({ action: "parse", page: top.title, prop: "wikitext", format: "json", formatversion: "2", redirects: "1" })}`, { hosts: [WIKI], name: "Wikipedia", timeoutMs: 7000, maxBytes: 3_000_000, cf: edgeCache(1800) }), [700, 2000]).then(({ data: page }) => page?.parse?.wikitext ?? "").catch(() => "");
    top.facts = factsBox(wikitext);
    const row = MOST.test(text) ? leadingRow(wikitext) : null;
    top.leads = row && `${row[0][1]} is first in Wikipedia's ranking: ${row.slice(1).map(([head, value]) => `${head.toLowerCase()} ${value}`).join(", ")}.`;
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
