import { badInput, notFound, unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson, fetchText, whenFree } from "../../lib/upstream.js";

const CROSSREF = "api.crossref.org";
const ARXIV = "export.arxiv.org";
const OPENALEX = "api.openalex.org";
const DATACITE = "api.datacite.org";
const KINDS = "filter=type:journal-article,type:proceedings-article,type:posted-content";
const FIELDS = "select=title,DOI,issued,type,score,is-referenced-by-count,author,container-title";
export const waits = { pauses: [2000, 5000], help: [1500], soon: 7000, enough: 20_000 };
const RECENT_YEARS = 2;

// Words that ask for papers but say nothing about the topic.
const ASKING = /\b(?:please|identify|locate|retrieve|return|(?:list |show |and )*(?:the )?(?:first|top|main|initial)(?: \w+)? (?:results?|hits?|matches|entries)|results?(?=\W*$)|dated|can you|could you|find|search(?: for)?|list|show|give|get|me|i need|i want|look(?:ing)? for|what are|what is|which|are there|is there|any|some|the|most|top|best|key|relevant|important|influential|seminal|notable|recent(?:ly)?|latest|new(?= (?:papers?|articles?|research|stud(?:y|ies)|publications?|preprints?|work)\b)|newest|published|peer[- ]reviewed|academic|scholarly|scientific|research|papers?|articles?|publications?|studies|study|literature|preprints?|journal|dois?|titles?|names?|cited|highly|about|regarding|concerning|related to|that (?:discuss|cover|address|study|examine)|discussing|covering|topic|subject|with their|and their|on arxiv|in crossref)\b/gi;
const SMALL = new Set("a an the of in on for and or to with by from at as is are was be how do does what which their its it this that via using based into between among than".split(" "));

// Journals put a mark in front of the title of a retracted paper.
const MARK = /^(?:retracted(?: article)?|withdrawn(?: article)?)\s*[:.\u2013-]\s*/i;
const GREEK = { "\u03b1": "alpha", "\u03b2": "beta", "\u03b3": "gamma", "\u03b4": "delta", "\u03ba": "kappa", "\u03bc": "mu" };
const plain = (text) => String(text ?? "").replace(MARK, "").replace(/[\u03b1-\u03b4\u03ba\u03bc]/g, (letter) => GREEK[letter]).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const stem = (word) => (word.length > 4 ? word.replace(/(?:ies|es|s)$/, "") : word);
export const wordsOf = (text) => [...new Set(plain(text).split(" ").filter((word) => word.length > 1 && !SMALL.has(word)).map(stem))];
const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'", "&ndash;": "\u2013", "&mdash;": "\u2013" };
const decode = (text) => text.replace(/&#(\d{2,6});/g, (found, code) => (Number(code) > 159 ? String.fromCodePoint(Number(code)) : found)).replace(/&(?:amp|lt|gt|quot|#39|apos|ndash|mdash);/g, (found) => ENTITIES[found]);
// Some titles arrive escaped twice.
const tidy = (text) => decode(decode(String(text ?? ""))).replace(/<[^>]{1,60}>/g, "").replace(/[\u0000-\u001f\s]+/g, " ").trim().slice(0, 300);

// "papers by Ada Obi on tides" names an author. A place, a body or one word alone is not taken for one.
const AUTHOR = /\b(?:(?:papers?|articles?|work|research|studies|publications?|preprints?|written|authored|published|co-?authored)\s+(?:written\s+|authored\s+|published\s+)?(?:by|from)|author:?)\s+(?:(?:Dr|Prof(?:essor)?)\.?\s+)?(\p{Lu}[\p{L}.'-]*(?:\s+(?:van|von|de|der|da|di|la|el|al|bin))*(?:\s+\p{Lu}[\p{L}.'-]*){1,3})(?=$|[\s,.;?!])/u;
const BODY = /\b(?:University|Institute|College|School|Hospital|Centre|Center|Lab|Labs|Laboratory|Google|Microsoft|Meta|OpenAI|DeepMind|Research|Group|Organi[sz]ation|Agency|Foundation|Society|Department)\b/;

export function readTopic(given, now = new Date().getUTCFullYear()) {
  const named = given.match(AUTHOR);
  const author = named && !BODY.test(named[1]) ? named[1].replace(/['\u2019]s$/, "").replace(/\.$/, "").trim() : null;
  const rest = author ? given.replace(named[0], " papers ").trim() : given;
  const alone = author && wordsOf(rest.replace(ASKING, " ").replace(/\b(?:since|after|before|during|published|years?|recent(?:ly)?|latest|newest|19\d\d|20\d\d)\b/gi, " ")).length === 0;
  const text = alone ? `${author}${/\d{4}|recent|latest|newest/i.test(rest) ? ` ${rest.match(/\b(?:since|after|from|before|in|between)?\s*(?:19|20)\d\d(?:\s*(?:to|and|-)\s*(?:19|20)\d\d)?|\b(?:recent(?:ly)?|latest|newest)\b/i)?.[0] ?? ""}` : ""}` : rest;
  const quoted = text.match(/["“]([^"”]{6,250})["”]/)?.[1];
  const years = [...text.matchAll(/\b(19[5-9]\d|20[0-4]\d)\b/g)].map(([year]) => Number(year));
  let from = null;
  let to = null;
  const range = text.match(/\b((?:19|20)\d\d)\s*(?:to|through|until|till|and|-|\u2013|\u2014)\s*((?:19|20)\d\d)\b/i);
  if (range) [from, to] = [Number(range[1]), Number(range[2])].sort((a, b) => a - b);
  else if (/\b(?:since|after|from)\s+(?:19|20)\d\d\b/i.test(text)) [from] = years;
  if (/\bbefore\s+(?:19|20)\d\d\b/i.test(text)) to = years.at(-1);
  if (!from && !to && years.length === 2) [from, to] = [Math.min(...years), Math.max(...years)];
  else if (!from && !to && years.length === 1 && /\b(?:in|published|during|year)\s+(?:19|20)\d\d\b/i.test(text)) [from, to] = [years[0], years[0]];
  if (!from && !to && /\b(?:recent(?:ly)?|latest|newest)\b/i.test(text)) from = now - RECENT_YEARS;
  const topic = (quoted ?? text.replace(ASKING, " ").replace(from || to ? /\b(?:since|after|from|before|in|during|years?|between|and|to|through|until|till|\u2013|-)?\s*(?:19|20)\d\d\b/gi : /$^/, " ")).replace(/[?!.;]+(?=\s|$)/g, " ").replace(/^[\s,:-]+|(?:[\s,:-]|\b(?:and|or)\b)+$/g, "").replace(/\s+/g, " ").replace(/^(?:on|of|for|in|into|to|and)\s+/i, "").replace(/\s+(?:on|of|for|in|and|with)$/i, "");
  if (wordsOf(topic).length === 0) throw badInput("query must name a topic, a title or an author.");
  return { topic: topic.slice(0, 250), from, to, ...(author ? { author } : {}) };
}

const year = (item) => item.issued?.["date-parts"]?.[0]?.[0] ?? null;

async function askCrossref({ from, to }, search, timeoutMs, pauses) {
  const dates = `${from ? `,from-pub-date:${from}` : ""}${to ? `,until-pub-date:${to}` : ""}`;
  const { data } = await whenFree(() => fetchJson(`https://${CROSSREF}/works?${search}&${KINDS}${dates}&${FIELDS}`, { hosts: [CROSSREF], name: "Crossref", timeoutMs, cf: edgeCache(86_400) }), pauses);
  const items = (data?.message?.items ?? []).map((item) => ({
    title: tidy(item.title?.[0]), doi: String(item.DOI ?? ""), year: year(item), cited: item["is-referenced-by-count"] ?? 0, score: item.score ?? 0,
    author: tidy(item.author?.[0]?.family), authors: (item.author ?? []).map(({ family, name }) => tidy(family ?? name)), venue: tidy(item["container-title"]?.[0]), from: "Crossref",
  }));
  return { total: data?.message?.["total-results"] ?? 0, items };
}
const crossref = (asked) => askCrossref(asked, `${asked.author ? `query.author=${encodeURIComponent(asked.author)}&` : ""}${asked.topic === asked.author ? "" : `query.bibliographic=${encodeURIComponent(asked.topic)}&`}rows=40`, 25_000, waits.pauses);

// The most cited titles with any of the topic's words, kept only when they hold them all.
async function classics(asked) {
  const { items } = await askCrossref(asked, `query.title=${encodeURIComponent(plain(asked.topic))}&sort=is-referenced-by-count&order=desc&rows=200`, 15_000, waits.help);
  const wanted = wordsOf(asked.topic);
  return items.map((item) => ({ ...item, score: 0 })).filter(({ title }) => { const words = new Set(wordsOf(title)); return wanted.every((word) => words.has(word)); });
}

async function arxiv({ topic, from, to, author }, query) {
  if (author) {
    const about = topic === author ? "" : `+AND+${wordsOf(topic).slice(0, 6).map((word) => `all:${word}`).join("+AND+")}`;
    const found = await askArxiv(`search_query=au:%22${plain(author).replaceAll(" ", "+")}%22${about}&max_results=25&sortBy=relevance`);
    return { ...found, items: found.items.map((item) => ({ ...item, authors: [author] })).filter((item) => (!from || item.year >= from) && (!to || item.year <= to)) };
  }
  const words = wordsOf(topic).slice(0, 8);
  const phrase = plain(plain(query).split(" ").length <= 14 ? query : topic).split(" ").slice(0, 14).join("+");
  const search = `ti:%22${phrase}%22+OR+%28${words.map((word) => `ti:${word}`).join("+AND+")}%29+OR+%28${words.map((word) => `abs:${word}`).join("+AND+")}%29`;
  const found = await askArxiv(`search_query=${search}&max_results=25&sortBy=relevance`);
  return { ...found, items: found.items.filter((item) => (!from || item.year >= from) && (!to || item.year <= to)) };
}

async function askArxiv(query) {
  const { text } = await fetchText(`https://${ARXIV}/api/query?${query}`, { hosts: [ARXIV], name: "arXiv", timeoutMs: 15_000 });
  const items = text.split("<entry>").slice(1).map((entry) => {
    const id = entry.match(/<id>https?:\/\/arxiv\.org\/abs\/([^<]+?)(?:v\d+)?<\/id>/)?.[1];
    return { title: tidy(entry.match(/<title>([\s\S]*?)<\/title>/)?.[1]), doi: id ? `10.48550/arXiv.${id}` : "", year: Number(entry.match(/<published>(\d{4})/)?.[1]) || null, cited: 0, score: 0, author: tidy(entry.match(/<name>([^<]*)<\/name>/)?.[1]).split(" ").at(-1), venue: "arXiv", from: "arXiv" };
  });
  return { total: Number(text.match(/totalResults[^>]*>(\d+)</)?.[1] ?? 0), items };
}

// The most cited papers with the topic in their title. This source is a help and never a need.
async function openAlex({ topic, from, to, author }) {
  const filter = [topic === author ? null : `title.search:${plain(topic)}`, author && `raw_author_name.search:${plain(author)}`, "is_paratext:false", from && `publication_year:>${from - 1}`, to && `publication_year:<${to + 1}`].filter(Boolean).join(",");
  const { data } = await whenFree(() => fetchJson(`https://${OPENALEX}/works?filter=${encodeURIComponent(filter)}&sort=cited_by_count:desc&per-page=15&select=title,doi,publication_year,cited_by_count,authorships,primary_location`, { hosts: [OPENALEX], name: "OpenAlex", timeoutMs: 8000, cf: edgeCache(86_400) }), waits.help);
  return (data?.results ?? []).map((item) => ({
    title: tidy(item.title), doi: String(item.doi ?? "").replace(/^https:\/\/doi\.org\//, "").replace(/^10\.48550\/arxiv\./, "10.48550/arXiv."), year: item.publication_year ?? null, cited: item.cited_by_count ?? 0, score: 0,
    author: tidy(item.authorships?.[0]?.author?.display_name).split(" ").at(-1), authors: (item.authorships ?? []).map(({ author }) => tidy(author?.display_name)), venue: tidy(item.primary_location?.source?.display_name), from: "OpenAlex",
  }));
}

// arXiv papers again, by citation, from the registry of their DOIs. It counts few of the citations, so weigh each more.
async function dataCite({ topic, from, to }) {
  const words = plain(topic).split(" ").filter((word) => word.length > 1 && !SMALL.has(word)).slice(0, 8);
  const query = [...words.map((word) => `titles.title:${word}`), "prefix:10.48550", ...(from || to ? [`publicationYear:[${from ?? "*"} TO ${to ?? "*"}]`] : [])].join(" AND ");
  const { data } = await fetchJson(`https://${DATACITE}/dois?${new URLSearchParams({ query, "page[size]": "10", sort: "-citation-count", "fields[dois]": "titles,citationCount,publicationYear,creators" })}`, { hosts: [DATACITE], name: "DataCite", timeoutMs: 28_000, cf: edgeCache(86_400) });
  return (data?.data ?? []).map(({ id, attributes }) => ({
    title: tidy(attributes?.titles?.[0]?.title), doi: String(id ?? "").replace(/^10\.48550\/arxiv\./, "10.48550/arXiv."), year: attributes?.publicationYear ?? null, cited: (attributes?.citationCount ?? 0) * 100, score: 0,
    author: tidy(attributes?.creators?.[0]?.familyName ?? attributes?.creators?.[0]?.name?.split(",")[0]), venue: "arXiv", from: "DataCite",
  }));
}

// Wait for every source, but once the main one and two others have answered don't hold them up for a slow one.
async function settleSoon(calls, late) {
  const done = calls.map(() => null);
  const each = calls.map((call, i) => call.then((value) => ({ status: "fulfilled", value }), (reason) => ({ status: "rejected", reason })).then((result) => { done[i] = result; }));
  const timers = [];
  const after = (ms) => new Promise((resolve) => { timers.push(setTimeout(resolve, ms)); });
  const held = () => done[0]?.status === "fulfilled" && done.filter((result) => result?.status === "fulfilled").length >= 3;
  const early = after(waits.soon).then(async () => { while (!held() && done.includes(null)) await Promise.race(each.filter((_, i) => !done[i])); });
  await Promise.race([Promise.all(each), early, after(waits.enough)]);
  timers.forEach(clearTimeout);
  while (!done.some((result) => result?.status === "fulfilled") && done.includes(null)) await Promise.race(each.filter((_, i) => !done[i]));
  return done.map((result) => result ?? late());
}

// Put papers whose title covers the topic first, then the more cited ones.
export function rank(topic, items, query = topic) {
  const wanted = wordsOf(topic);
  const exact = [plain(topic), plain(query)];
  const top = Math.max(1, ...items.map(({ score }) => score));
  const seen = new Set();
  return items.filter(({ title, doi }) => title.length > 8 && !/^10\.\d/.test(title) && /^10\.\d{4,9}\/\S{1,150}$/.test(doi) && !/^(?:correction|erratum|corrigendum|retraction\b|faculty opinions|review for|author response|decision letter)/i.test(title)).map((item, place) => {
    const words = new Set(wordsOf(item.title));
    const covers = wanted.filter((word) => words.has(word)).length / wanted.length;
    // "LoRA: Low-Rank Adaptation of ..." is often asked for without its short name.
    const same = [item.title, item.title.replace(/^[^:]{1,30}:\s+(?=\S+ \S+ \S+)/, "")].some((title) => exact.includes(plain(title)));
    // Copies of a famous title turn up under other DOIs. The arXiv one is the authors' own.
    return { ...item, covers, same, rank: covers * 10 + Math.log10(1 + item.cited) * 1.2 + (item.score / top) * 2 + (item.from === "arXiv" ? 1.2 - place * 0.02 : 0) + (same ? (item.doi.startsWith("10.48550/") ? 20 : 10) : 0) };
  }).sort((a, b) => b.rank - a.rank).filter(({ title }) => { const key = plain(title); return !seen.has(key) && seen.add(key); });
}

const cut = (text, max) => (text.length <= max ? text : `${text.slice(0, max - 3).replace(/\s+\S*$/, "")}...`);

const STATUS = /\bretract\w*|\bwithdrawn\b|\bbibliographic\b|\bexpressions? of concern\b|\b(?:reliab|valid|trustworth|credib)\w*|\bstill (?:stand|hold)s?\b|\b(?:publication|citation) (?:status|details|record)\b|\b(?:ok(?:ay)?|safe|fine|right) to (?:cite|use|rely)|\b(?:cite|citing|rely|relying)\b|\b(?:be cited|relied on)\b/i;
const DAY = ({ updated }) => (updated?.["date-parts"]?.[0] ?? []).map((part) => String(part).padStart(2, "0")).join("-");
const NOTICES = { retraction: "retracted", withdrawal: "withdrawn", removal: "removed", "partial_retraction": "partly retracted", "expression_of_concern": "given an expression of concern", correction: "corrected", corrigendum: "corrected", erratum: "corrected" };

// What the registry says has happened to a paper since it came out.
export function statusOf(item) {
  const title = tidy(item.title?.[0]);
  const own = item.DOI;
  const seen = new Set();
  const notices = (item["updated-by"] ?? []).map((one) => ({ kind: NOTICES[String(one.type).replaceAll("-", "_")] ?? null, date: DAY(one), doi: String(one.DOI ?? "") }))
    .filter(({ kind }) => kind).sort((a, b) => (a.doi === own) - (b.doi === own) || b.date.localeCompare(a.date)).filter(({ kind }) => !seen.has(kind) && seen.add(kind));
  const gone = notices.find(({ kind }) => /^(?:retracted|withdrawn|removed)$/.test(kind)) ?? (MARK.test(title) ? { kind: /^withdrawn/i.test(title) ? "withdrawn" : "retracted" } : null);
  const said = ({ kind, date, doi }) => `${kind}${date ? ` on ${date}` : ""}${doi ? ` (notice DOI ${doi})` : ""}`;
  const names = (item.author ?? []).map(({ family, name }) => tidy(family ?? name)).filter(Boolean);
  const by = names.length > 3 ? `${names[0]} and ${names.length - 1} others` : names.join(", ").replace(/, (?=[^,]*$)/, " and ");
  const where = [item.volume && `volume ${item.volume}`, item.issue && `issue ${item.issue}`, item.page && (/^(\w+)-\1$/.test(item.page) ? `page ${item.page.split("-")[0]}` : `${/-/.test(item.page) ? "pages" : "page"} ${item.page}`)].filter(Boolean).join(", ");
  const venue = tidy(item["container-title"]?.[0]) || tidy(item.publisher);
  const others = notices.filter((one) => one !== gone);
  const record = `"${title.replace(MARK, "")}"${by ? `, by ${by},` : ""} ${item.type === "posted-content" ? "was posted" : "was published"}${venue ? ` in ${venue}` : ""}${year(item) ? ` in ${year(item)}` : ""}${where ? ` (${where})` : ""}, DOI ${item.DOI}.`;
  const verdict = gone
    ? `This paper was ${said(gone)}. Don't rely on its findings, and cite it only as a ${gone.kind} paper.`
    : others.length ? `This paper has not been retracted, but it has been ${others.map(said).join(" and ")}. Read that notice before you rely on it.` : "This paper has not been retracted: Crossref, which holds the Retraction Watch records, lists no retraction, correction or expression of concern for it. That says nothing on how strong its evidence is.";
  return { retracted: Boolean(gone), notices: notices.map(said), told: `${verdict} ${record}${gone && others.length ? ` It was also ${others.map(said).join(" and ")}.` : ""} It has ${(item["is-referenced-by-count"] ?? 0).toLocaleString("en-US")} citations in Crossref.` };
}

async function byDoi(doi) {
  const { status, data } = await whenFree(() => fetchJson(`https://${CROSSREF}/works/${encodeURIComponent(doi)}`, { hosts: [CROSSREF], name: "Crossref", timeoutMs: 20_000 }), waits.pauses);
  if (status === 404) throw notFound(`Crossref has no paper with the DOI ${doi.slice(0, 80)}.`);
  const item = data.message;
  return { total: 1, items: [{ title: tidy(item.title?.[0]), doi: item.DOI, year: year(item), cited: item["is-referenced-by-count"] ?? 0, author: tidy(item.author?.[0]?.family), venue: tidy(item["container-title"]?.[0]), from: "Crossref", covers: 1 }], status: statusOf(item) };
}

// The paper that a question on its status names by title. Letters and notices share titles, so a marked one comes first, then the most cited.
async function byTitle(query, question) {
  const title = (/["\u201c]([^"\u201d]{12,300})["\u201d]/.exec(`${query} ${question}`)?.[1] ?? query).replace(MARK, "");
  const wanted = wordsOf(title);
  if (wanted.length < 3) return null;
  const { items } = await askCrossref({}, `query.title=${encodeURIComponent(title)}&rows=20`, 12_000, waits.pauses);
  const near = items.filter(({ title: other }) => { const words = wordsOf(other); return words.filter((word) => wanted.includes(word)).length / new Set([...words, ...wanted]).size >= 0.8 && !/^(?:retraction|expression|correction|erratum|corrigendum|comment)\b/i.test(other); });
  const [best] = near.sort((a, b) => MARK.test(b.title) - MARK.test(a.title) || b.cited - a.cited);
  return best ? byDoi(best.doi) : null;
}

const doiIn = (text) => {
  const doi = text.match(/\b10\.\d{4,9}\/[^\s"<>]+/)?.[0].replace(/[.,;?]+$/, "");
  return doi && doi.split(")").length > doi.split("(").length ? doi.replace(/\)[^)]*$/, "") : doi;
};

export async function searchPapers({ query, question = "" }) {
  const asksStatus = STATUS.test(question) || STATUS.test(query);
  const doi = doiIn(query) ?? (asksStatus ? doiIn(question) : undefined);
  const paperId = query.match(/arxiv\S{0,12}?[.:/\s](\d{4}\.\d{4,5})/i)?.[1];
  let total;
  let found;
  let topic = query;
  let status = null;
  let by = null;
  if (paperId) {
    const { items } = await whenFree(() => askArxiv(`id_list=${paperId}`), waits.pauses);
    found = items.filter(({ title, doi: id }) => id && title !== "Error").slice(0, 1).map((item) => ({ ...item, covers: 1 }));
    total = found.length;
  } else if (doi) ({ total, items: found, status } = await byDoi(doi));
  const titled = !found && asksStatus && await byTitle(query, question).catch(() => null);
  if (titled) ({ total, items: found, status } = titled);
  if (!found) {
    const asked = readTopic(query);
    topic = asked.topic;
    const [cross, archive, ...cited] = await settleSoon([crossref(asked), arxiv(asked, query), openAlex(asked), classics(asked), dataCite(asked)], () => ({ status: "rejected", reason: unavailable("Crossref did not answer in time. Try again shortly.") }));
    const more = cited.flatMap(({ value }) => value ?? []);
    if (cross.status === "rejected" && (archive.status === "rejected" || archive.value.items.length === 0) && more.length === 0) throw cross.reason;
    found = rank(topic, [...(cross.value?.items ?? []), ...(archive.value?.items ?? []), ...more], query);
    if (asked.author) {
      const family = plain(asked.author).split(" ").at(-1);
      const theirs = found.filter(({ authors = [] }) => authors.some((one) => plain(one).split(" ").at(-1) === family || plain(one) === family));
      if (theirs.length) { by = asked.author; found = theirs.map((item) => (topic === by ? { ...item, covers: 1 } : item)); }
    }
    // A paper that shares few words with the topic is not a match worth naming.
    const close = found.filter(({ covers, same }) => same || covers >= (by ? 0.34 : 0.5));
    found = close.length > 0 ? close : found.filter(({ covers }) => covers >= 0.3);
    total = Math.max(cross.value?.total ?? 0, archive.value?.total ?? 0);
  }
  if (found.length === 0) throw notFound(`No paper found on ${cut(topic, 80)}.`);
  const papers = found.slice(0, 5);
  const line = ({ title, author, year: when, doi: id }) => `"${title}" (${[author, when].filter(Boolean).join(", ")}, DOI ${id})`;
  const sources = [...new Set(papers.map(({ from }) => from))].join(", ").replace(/, (?=\w+$)/, " and ");
  return {
    ...(status ? { retracted: status.retracted, notices: status.notices, whole: true } : {}),
    query: topic, paper_titles: papers.map(({ title }) => title), dois: papers.map(({ doi: id }) => id), total_matches: total,
    brief: cut(papers.length === 1 ? `Best match: ${papers[0].title}` : `${papers.length} papers, led by ${papers[0].title}`, 79),
    years: papers.map(({ year: when }) => when), source: sources,
    answer: status ? `${status.told} Found through ${sources}.` : `${papers.length === 1 ? "The closest paper" : `The ${papers.length} closest papers`}${by && topic !== by ? ` by ${by}` : ""} ${by && topic === by ? "by" : "on"} ${cut(topic, 100)}: ${papers.map(line).join("; ")}. Found through ${sources}.`,
  };
}
