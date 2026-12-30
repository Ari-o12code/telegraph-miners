import { clean } from "../../lib/model.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";
import { terms } from "../search/pages.js";

const [ALEX, PMC, CROSSREF] = ["api.openalex.org", "www.ebi.ac.uk", "api.crossref.org"];

// OpenAlex keeps an abstract as each word with its places.
export function abstractOf(index) {
  const words = [];
  for (const [word, places] of Object.entries(index ?? {})) for (const place of places) words[place] = word;
  return words.filter(Boolean).join(" ");
}

// place is where the source itself ranks the paper.
const row = (place) => (title, year, author, doi, cited, text, kind = "") => ({ place, title: clean(title, 220), year: Number(year) || null, author: clean(author, 60), url: doi ? `https://doi.org/${String(doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\//, "")}` : null, cited: Number(cited) || 0, text: clean(text, 2400), kind });

async function openAlex(topic) {
  const query = new URLSearchParams({ search: topic, "per-page": "8", filter: "has_abstract:true,is_retracted:false", select: "title,publication_year,doi,cited_by_count,abstract_inverted_index,authorships,type" });
  const { data } = await whenFree(() => fetchJson(`https://${ALEX}/works?${query}`, { hosts: [ALEX], name: "OpenAlex", timeoutMs: 7000, maxBytes: 4_000_000, cf: edgeCache(86_400) }), [800, 2000]);
  return (data?.results ?? []).map((one, place) => row(place)(one.title, one.publication_year, one.authorships?.[0]?.author?.display_name, one.doi, one.cited_by_count, abstractOf(one.abstract_inverted_index), one.type));
}

async function europePmc(topic, best) {
  const query = new URLSearchParams({ query: `(${topic.replace(/[():"]/g, " ")}) AND HAS_ABSTRACT:Y${best ? " sort_cited:y" : ""}`, format: "json", resultType: "core", pageSize: "6" });
  const { data } = await fetchJson(`https://${PMC}/europepmc/webservices/rest/search?${query}`, { hosts: [PMC], name: "Europe PMC", timeoutMs: 9000, maxBytes: 4_000_000, cf: edgeCache(86_400) });
  return (data?.resultList?.result ?? []).map((one, place) => row(place)(one.title, one.pubYear, one.authorString?.split(",")[0], one.doi, one.citedByCount, String(one.abstractText ?? "").replace(/<[^>]+>/g, " "), (one.pubTypeList?.pubType ?? []).join(", ")));
}

async function crossref(topic) {
  const query = new URLSearchParams({ "query.bibliographic": topic, filter: "has-abstract:true,type:journal-article", rows: "10", select: "title,abstract,DOI,issued,author,is-referenced-by-count" });
  const { data } = await fetchJson(`https://${CROSSREF}/works?${query}`, { hosts: [CROSSREF], name: "Crossref", timeoutMs: 9000, maxBytes: 4_000_000, cf: edgeCache(86_400) });
  return (data?.message?.items ?? []).map((one, place) => row(place)(one.title?.[0], one.issued?.["date-parts"]?.[0]?.[0], one.author?.[0]?.family, one.DOI, one["is-referenced-by-count"], String(one.abstract ?? "").replace(/<jats:title>[^<]*<\/jats:title>/g, " ").replace(/<[^>]+>/g, " ")));
}

// Words that shape the question but rarely stand in a paper's title, since the search wants every word.
const SHAPE = /\b(?:rais(?:e|es|ing)|lower(?:s|ing)?|reduc(?:e|es|ing)|increas(?:e|es|ing)|chang(?:e|es|ing)|affects?|improv(?:e|es|ing)|helps?|causes?|effective(?:ness)?|effects?|evidence|stud(?:y|ies)|research|shows?|suggests?|says?|main|key|major|compar(?:e|ed|ison)|versus|vs|differences?|between|handle|works?|working|actually|really|current(?:ly)?|recent(?:ly)?|best|better|more|less|than|cost|using|used|role|impact|drinking|eating|taking|long-?term|short-?term|explain|describe|summari[sz]e|known|there|people|limits?|limitations?|challenges?)\b/gi;
const subject = (topic) => topic.replace(SHAPE, " ").replace(/\s+/g, " ").trim();
const roots = (text) => [...new Set(terms(text).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 3).map((word) => word.replace(/(?:ing|ed|es|s|ies|y)$/, "")))];
const REVIEW = /review|meta-analysis|guideline/i;

// Papers with their abstracts, those that cover the question best first, reviews and well-cited ones ahead of the rest.
export async function studies(question, count = 6) {
  const topic = terms(question).slice(0, 180);
  const narrow = subject(topic) || topic;
  const found = (await Promise.allSettled([openAlex(narrow), europePmc(narrow, true), europePmc(narrow), crossref(narrow), ...(narrow === topic ? [] : [openAlex(topic)])])).flatMap(({ value }) => value ?? []);
  const wanted = roots(narrow);
  const seen = new Set();
  return found.filter(({ title, text, url }) => { const key = title.toLowerCase(); if (!url || text.length < 120 || seen.has(key)) return false; seen.add(key); return true; }).map((one) => {
    const [head, body] = [one.title.toLowerCase(), one.text.toLowerCase()];
    const named = wanted.filter((word) => head.includes(word)).length;
    const covers = wanted.length ? wanted.filter((word) => head.includes(word) || body.includes(word)).length / wanted.length : 0;
    return { ...one, covers, score: covers * 6 + (wanted.length ? (named / wanted.length) * 10 : 0) - one.place * 0.4 + Math.min(3, Math.log10(1 + one.cited)) + (REVIEW.test(`${one.title} ${one.kind}`) ? 1.5 : 0) };
  }).filter(({ covers }) => covers >= 0.5).sort((a, b) => b.score - a.score).slice(0, count);
}

// An abstract's opening and its end, where the results stand.
export const gist = (text, max = 950) => (text.length <= max ? text : `${text.slice(0, 250).replace(/\s+\S*$/, "")} ... ${text.slice(250 - max).replace(/^\S*\s+/, "")}`);
export const cite = ({ title, author, year }) => [author, year].filter(Boolean).join(", ") || title;
