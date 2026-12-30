import { badInput } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, ask, tidy } from "../../lib/model.js";
import { findTarget } from "../../lib/probe.js";
import { bestSentence } from "../search/pages.js";
import { fetchPage } from "./page.js";

const RULES = `You take facts out of a document exactly as it states them.
- "values": one object for each thing the request asks for, in its order, with "name" (the name that the request uses) and "value" (the value as written in the document, with its unit, currency or date, or null when the document doesn't state it). When a thing occurs several times, join the values with "; ". Never guess, work out or fill in a value that isn't there, unless the request asks for a sum or a count.
- When the request is a question, give one object with "name": "Answer" and, as "value", one or two full sentences that answer it from the document.
- When the request asks for the main text, a summary or a list, put that in "value".
- "title": the document's title or a plain name for it in at most ten words. "entities": up to 15 names, dates, amounts and places that the document states, the most important first.
Fields: exactly those above.`;

const FINDERS = [
  [/e-?mail/i, /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g], [/phone|telephone|contact number/i, /\+?\d[\d ().-]{7,16}\d/g], [/date|when|deadline|due|expir/i, /\b(?:\d{4}-\d\d-\d\d|\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2},? \d{4}|\d{1,2}\/\d{1,2}\/\d{2,4})\b/gi],
  [/total|amount|price|cost|fee|balance|salary|pay|wage|rent|deposit/i, /(?:[$€£₦¥]|\bN(?=\d)|\b(?:USD|EUR|GBP|NGN)\s?)\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:million|billion|thousand)\b)?(?:\s(?:per|a) (?:year|month|week|day|hour|night)\b)?/g], [/\burls?\b|links?|website/i, /https?:\/\/[^\s"'<>)]+/g],
];
const cut = (text, max) => (text.length <= max ? text : text.slice(0, max).replace(/\s+\S*$/, ""));

const NAME = String.raw`\p{Lu}[\p{L}'’-]+(?:\s(?:\p{Lu}\.|de|van|von|bin|al))*(?:\s\p{Lu}[\p{L}'’-]+){1,2}`;
const sentences = (text) => text.replace(/\s+/g, " ").split(/(?<!\b(?:Dr|Mr|Mrs|Ms|St|vs|No|Inc|Ltd|[A-Z]))(?<=[.!?]["')\]]*)\s+(?=["'(]?[\p{Lu}\d])/u).map((line) => line.trim()).filter((line) => line.length > 25 && /[.!?]["')\]]*$/.test(line));
const unique = (list, max) => [...new Set(list.map((one) => one.trim()))].slice(0, max).join("; ") || null;

// Things a page or a letter says without a label: its title, its writer, its gist, the people and places in it.
function unlabelled(name, text, title) {
  if (/^(?:title|headline|heading|subject)s?$/i.test(name)) return title || text.match(/^(?:title|og:title|headline|subject): (.+)$/im)?.[1] || text.trim().split("\n")[0].slice(0, 160);
  if (/\b(?:author|writer|byline|written by)\b/i.test(name)) return text.match(/^(?:author|article:author|byl|creator): (.+)$/im)?.[1] ?? text.match(new RegExp(`\\b(?:[Ww]ritten by|[Bb]y|Author:?)\\s+(${NAME})`, "u"))?.[1] ?? null;
  if (/\b(?:main (?:text|points?|content|idea)|summary|gist|content|body|key points?|overview|description)\b/i.test(name)) return sentences(text).slice(0, 4).join(" ").slice(0, 900) || null;
  const people = /\bname$/i.test(name) ? 1 : 8;
  if (/\b(?:names?|people|persons?|parties|signator\w+)\b/i.test(name)) return unique([...text.replace(/\bBy\s/g, "").matchAll(new RegExp(NAME, "gu"))].map(([one]) => one).filter((one) => !/^(?:By|The|This|That|These|On|In|At|For|From|And|But|Our|Your|We|If|When|After|Before)\s/.test(one)), people);
  if (/^(?:merchant|vendor|seller|store|shop|restaurant|supplier|company|business)(?: name)?$/i.test(name)) return text.trim().match(/^\p{Lu}[^,;:\n]{2,60}(?=[,;\n])/u)?.[0] ?? null;
  if (/^(?:term|duration|length|period|lease term)$/i.test(name)) return text.match(/\b\d+[- ](?:day|week|month|year)s?\b/i)?.[0] ?? null;
  if (/^(?:job|job title|role|position)$/i.test(name)) return text.match(/\b(?:vacancy|hiring|wanted|position|role|job)\b\s*(?:for|:|-)?\s*(?:an? )?([\p{L} -]{3,40}?)(?=\s(?:in|at|for|to)\b|[,.\n])/iu)?.[1]?.trim() ?? null;
  if (/^(?:order|flight|invoice|reference|ref|ticket|booking|account|po|tracking)(?: (?:number|no|id))?$/i.test(name)) return text.match(/#\s?([\w-]*\d[\w-]*)/)?.[1] ?? text.match(new RegExp(`\\b${name.split(" ")[0]}\\s*(?:number|no\\.?|id|#)?\\s*[:#]?\\s*([A-Z]*-?\\d[\\w-]*)`, "i"))?.[1] ?? null;
  const hours = text.match(/\b\d{1,2}[:.]\d\d(?:\s?[ap]\.?m\.?)?(?:\s?(?:UTC|GMT|WAT))?|\b\d{1,2}\s?[ap]\.?m\.?/gi) ?? [];
  if (/\b(?:start|begin\w*|opening|departure) time\b/i.test(name)) return hours[0] ?? null;
  if (/\b(?:end|finish\w*|closing|arrival) time\b/i.test(name)) return hours[1] ?? null;
  if (/^times?$/i.test(name)) return unique(hours, 4);
  if (/\b(?:growth|change|increase|decrease)\b/i.test(name)) return text.match(/\b(?:up|down|rose|fell|grew|increased?|decreased?)(?: by)? (?:about )?\d+(?:\.\d+)?\s?%/i)?.[0] ?? text.match(/\d+(?:\.\d+)?\s?%/)?.[0] ?? null;
  if (/\b(?:location|place|city|address|venue)\b/i.test(name)) return text.match(/\b(?:[Aa]ddress|[Ss]hip to|[Ll]ocation|[Vv]enue)\s*:?\s*([^.;\n]{4,80})/)?.[1]?.trim() ?? text.match(/(?<=[,.]\s|\b(?:in|at)\s)\p{Lu}[\p{L}'-]+(?:,\s\p{Lu}[\p{L}'-]+)+/u)?.[0] ?? text.match(/\b(?:in|at)\s(\p{Lu}[\p{L}'-]+(?:\s\p{Lu}[\p{L}'-]+)*)/u)?.[1] ?? null;
  // "3 bedrooms" for bedrooms.
  const counted = text.match(new RegExp(`\\b(\\d(?:[\\d,.]*\\d)?)\\s+(?:\\w+\\s)?${name.replace(/^(?:number of|total)\s+/i, "").replace(/[^\p{L}\d ]/gu, "").replace(/s$/, "")}s?\\b`, "iu"))?.[1];
  if (counted) return counted;
  if (/\bpercent\w*|\brates?\b/i.test(name)) return unique(text.match(/\d+(?:\.\d+)?\s?%/g) ?? [], 5);
  return null;
}

// Plain patterns for when the model is out: labelled lines first, then values by their form.
export function byPatterns(text, fields, title = "") {
  // A score is written as two numbers.
  const score = /\b(?:score|result)\b/i.test(fields) && text.match(/\b\d{1,3}\s?[-–:]\s?\d{1,3}\b/)?.[0];
  if (score) return [{ name: "Answer", value: `The score was ${score}.` }];
  // A question takes the sentence that answers it best.
  if (/\?\s*$|^\W*(?:who|what|when|where|which|why|how)\b/i.test(fields)) {
    const best = bestSentence([{ title: "", text }], fields);
    return [{ name: "Answer", value: best?.line ?? (sentences(text).slice(0, 2).join(" ") || null) }];
  }
  const plain = fields.replace(/^\W*(?:please\s+)?(?:extract|get|find|list|give(?: me)?|return|pull(?: out)?|read)\s+(?:the\s+|all\s+)*/i, "").replace(/\s+(?:from|in|of) (?:the|this) (?:page|text|document|article|email|letter|contract|content|url|site)\b.*$/i, "").replace(/https?:\/\/\S+/g, "");
  const list = plain.split(/,|;|\band\b|\n/).map((name) => name.trim().replace(/^(?:the|its|all|any|every)\s+/i, "").replace(/[.:]$/, "")).filter(Boolean).slice(0, 12);
  return list.map((name) => {
    const key = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    const labelled = text.match(new RegExp(`(?:^|[\\n;,.])\\s*(?:the\\s+)?${key}\\s*(?:is|was|:|=|-)\\s*([^\\n;]{1,120})`, "i"))?.[1]?.trim().split(/(?<!\b(?:Dr|Mr|Mrs|Ms|St|No|Inc|Ltd))\.\s+(?=\p{Lu})/u)[0];
    // "Rent £950" has no colon, but the figure follows its name.
    const beside = text.match(new RegExp(`\\b${key.replace(/^(?:monthly|weekly|annual|yearly|total)\\s\+/i, "")}\\s+(?:of\\s+)?((?:[$€£₦]|[A-Z]{3}\\s?)?[A-Z]{0,3}\\d[\\d,.]*(?:[A-Z]\\b)?(?:\\s?(?:million|billion|thousand|m|bn|k)\\b)?(?:\\s?(?:a|per) \\w+)?|\\p{Lu}[\\p{L}'’-]+(?:\\s\\p{Lu}[\\p{L}'’-]+)*)`, "iu"))?.[1]?.replace(/[.,]$/, "");
    // "End date" isn't any date: the word in front has to be in the text too.
    const [, front] = name.toLowerCase().match(/^(\p{L}{3,})\s+(?:date|amount|price|cost|fee|phone|number|link)/u) ?? [];
    const stated = !front || /^(?:publi\w+|posted|contact|main|event|email|document|issue)$/.test(front) || text.toLowerCase().includes(front.replace(/(?:ing|ed|s)$/, ""));
    const formed = stated ? FINDERS.find(([words]) => words.test(name))?.[1] : null;
    return { name, value: labelled?.replace(/[.,]$/, "") ?? beside ?? (formed ? [...new Set(text.match(formed) ?? [])].slice(0, 5).join("; ") || null : null) ?? unlabelled(name, text, title) };
  });
}

export async function readContent({ content, fields = "", question = "" }, ai) {
  const alone = content.trim();
  const target = /^https?:\/\/\S+$/i.test(alone) || (alone.length < 300 && !/\n/.test(alone) && /^(?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?$/i.test(alone)) || (alone.length < 400 && /https?:\/\//i.test(alone)) ? findTarget(alone) : null;
  if (!target && alone.replace(/\s/g, "").length < 8) throw badInput("Send the content to read, or a public web address.");
  const page = target ? await fetchPage(target) : null;
  const facts = page ? Object.entries(page.metas).map(([key, value]) => `${key}: ${value}`).join("\n") : "";
  const text = page ? page.text : content;
  if (page && text.length < 40 && !facts && !page.data.length) throw badInput(`${target.hostname} builds that page with scripts, so there is no text in it to read.`);
  const wanted = [fields, question && question !== content && question !== fields && !question.includes(content) ? question : "", target && alone !== target.href ? alone : ""].filter(Boolean).join("\n") || "The title, the author, the date and the main points.";
  const document = [page?.title && `Title: ${page.title}`, facts, page?.data.length && `Data in the page: ${page.data.join(" ")}`, text].filter(Boolean).join("\n").slice(0, 11_000);
  const said = await ask(ai, RULES, `Request: ${wanted}\n\n[Document${page ? ` at ${page.url}` : ""}]\n${document}`, ({ values, title, entities }) => {
    const list = (Array.isArray(values) ? values : []).filter((one) => one?.name).map(({ name, value }) => ({ name: tidy(name, 80), value: value === null || value === undefined || value === "" ? null : tidy(Array.isArray(value) ? value.join("; ") : typeof value === "object" ? JSON.stringify(value) : value, 1500) })).slice(0, 20);
    return list.length ? { list, title: tidy(title, 200), entities: (Array.isArray(entities) ? entities : []).map((one) => tidy(typeof one === "object" ? one?.value ?? one?.name : one, 100)).filter(Boolean).slice(0, 15), by: SMALL_NAME } : null;
  }, { model: MODEL_SMALL, maxTokens: 2600 }).catch(() => ({ list: byPatterns(`${facts}\n${text}`, fields || question.replace(content, "").trim() || (target && alone !== target.href ? alone.replace(target.href, "") : "") || "title, author, date, main points", page?.title), title: "", entities: [], by: "patterns" }));
  const found = said.list.filter(({ value }) => value !== null);
  const missing = said.list.filter(({ value }) => value === null).map(({ name }) => name);
  const pairs = found.map(({ name, value }) => (name === "Answer" ? value : `${name}: ${value}`));
  return {
    title: page?.title || said.title || null, url: page?.url ?? null, content: cut(text.replace(/\s+/g, " ").trim(), 1500), entities: said.entities.length ? said.entities : found.map(({ value }) => cut(value, 100)), values: pairs, brief: cut(pairs.join("; "), 80), judged_by: said.by,
    answer: `${pairs.length ? `${pairs.join(". ")}.`.replace(/\.{2,}(?=\s|$)/g, ".") : "None of what was asked for is stated there."}${missing.length ? ` Not stated: ${missing.join(", ")}.` : ""}${page ? ` Read from ${page.title ? `"${page.title}", ` : ""}${page.url}.` : ""}`,
  };
}
