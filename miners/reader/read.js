import { badInput } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, ask, tidy } from "../../lib/model.js";
import { findTarget } from "../../lib/probe.js";
import { fetchPage } from "./page.js";

const RULES = `You take facts out of a document exactly as it states them.
- "values": one object for each thing the request asks for, in its order, with "name" (the name that the request uses) and "value" (the value as written in the document, with its unit, currency or date, or null when the document doesn't state it). When a thing occurs several times, join the values with "; ". Never guess, work out or fill in a value that isn't there, unless the request asks for a sum or a count.
- When the request is a question, give one object with "name": "Answer" and, as "value", one or two full sentences that answer it from the document.
- When the request asks for the main text, a summary or a list, put that in "value".
- "title": the document's title or a plain name for it in at most ten words. "entities": up to 15 names, dates, amounts and places that the document states, the most important first.
Fields: exactly those above.`;

const FINDERS = [
  [/e-?mail/i, /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g], [/phone|telephone|contact number/i, /\+?\d[\d ().-]{7,16}\d/g], [/date|when|deadline|due/i, /\b(?:\d{4}-\d\d-\d\d|\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2},? \d{4}|\d{1,2}\/\d{1,2}\/\d{2,4})\b/gi],
  [/total|amount|price|cost|fee|balance/i, /(?:[$€£₦¥]|\b(?:USD|EUR|GBP|NGN)\s?)\s?\d[\d,]*(?:\.\d+)?/g], [/\burls?\b|links?|website/i, /https?:\/\/[^\s"'<>)]+/g],
];
const cut = (text, max) => (text.length <= max ? text : text.slice(0, max).replace(/\s+\S*$/, ""));

// Plain patterns for when the model is out: labelled lines first, then values by their form.
export function byPatterns(text, fields) {
  return fields.split(/,|;|\band\b|\n/).map((name) => name.trim()).filter(Boolean).slice(0, 12).map((name) => {
    const key = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    const labelled = text.match(new RegExp(`(?:^|[\\n;,.])\\s*(?:the\\s+)?${key}\\s*(?:is|was|:|=|-)\\s*([^\\n;]{1,120})`, "i"))?.[1]?.trim();
    const formed = FINDERS.find(([words]) => words.test(name))?.[1];
    return { name, value: labelled?.replace(/[.,]$/, "") ?? (formed ? [...new Set(text.match(formed) ?? [])].slice(0, 3).join("; ") || null : null) };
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
  }, { model: MODEL_SMALL, maxTokens: 2600 }).catch(() => ({ list: byPatterns(`${facts}\n${text}`, fields || "date, total"), title: "", entities: [], by: "patterns" }));
  const found = said.list.filter(({ value }) => value !== null);
  const missing = said.list.filter(({ value }) => value === null).map(({ name }) => name);
  const pairs = found.map(({ name, value }) => (name === "Answer" ? value : `${name}: ${value}`));
  return {
    title: page?.title || said.title || null, url: page?.url ?? null, content: cut(text.replace(/\s+/g, " ").trim(), 1500), entities: said.entities.length ? said.entities : found.map(({ value }) => cut(value, 100)), values: pairs, brief: cut(pairs.join("; "), 80), judged_by: said.by,
    answer: `${pairs.length ? `${pairs.join(". ")}.`.replace(/\.{2,}(?=\s|$)/g, ".") : "None of what was asked for is stated there."}${missing.length ? ` Not stated: ${missing.join(", ")}.` : ""}${page ? ` Read from ${page.title ? `"${page.title}", ` : ""}${page.url}.` : ""}`,
  };
}
