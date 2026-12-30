import { addDays } from "../../lib/dates.js";
import { badInput, unavailable } from "../../lib/errors.js";
import { readPeriod } from "../../lib/period.js";
import { companyFilings, findCompany, mentions, recalls, registerDocuments } from "./sources.js";

const SHOWN = 10;
const INSIDER = /^(?:3|4|5|144)(?:\/A)?$/;
const FORMS = [
  [/\b10-?ks?\b|\bannual reports?\b/i, /^(?:10-K|20-F|40-F|10-KT)(?:\/A)?$/, "10-K", "annual report"], [/\b10-?qs?\b|\bquarterly reports?\b/i, /^10-QT?(?:\/A)?$/, "10-Q", "quarterly report"], [/\b8-?ks?\b|\bcurrent reports?\b|\bmaterial events?\b/i, /^8-K(?:\/A)?$/, "8-K", "8-K"], [/\b6-?ks?\b/i, /^6-K(?:\/A)?$/, "6-K", "6-K"], [/\b20-?f\b/i, /^20-F(?:\/A)?$/, "20-F", "20-F"],
  [/\bproxy\b|\bdef ?14a\b/i, /^(?:DEF|DEFA|PRE)R? ?14A$/, "DEF 14A", "proxy statement"], [/\bs-?1\b/i, /^S-1(?:\/A)?$/, "S-1", "S-1"], [/\bs-?3\b/i, /^S-3(?:ASR)?(?:\/A)?$/, "S-3", "S-3"], [/\bs-?4\b/i, /^S-4(?:\/A)?$/, "S-4", "S-4"], [/\bs-?8\b/i, /^S-8/, "S-8", "S-8"], [/\b13-?f\b/i, /^13F/, "13F-HR", "13F"], [/\b13-?[dg]\b/i, /13[DG]/, "SC 13G", "13D or 13G"],
  [/\binsiders?\b|\bform 4s?\b|\bform 144\b/i, INSIDER, "4", "insider"], [/\bprospectus(?:es)?\b|\b424b\d?\b/i, /^424B/, "424B2", "prospectus"],
];
const TOPICS = [[/\bcyber|\bdata breach|\bhack/i, /cybersecurity/, "cybersecurity incident"], [/\b(?:earnings|financial results|results)\b/i, /financial results/, "results"], [/\b(?:director|officer|ceo|cfo|executive|management) (?:change|departure|appointment|resign)|\bnew (?:ceo|cfo)\b/i, /officer change/, "director or officer change"], [/\bauditor\b/i, /auditor/, "auditor change"], [/\bbankruptcy|chapter 11\b/i, /bankruptcy/, "bankruptcy"], [/\b(?:acquisition|merger|acquire)/i, /acquisition|merger|material agreement/, "deal"]];
const NOISE = /\b(?:please|anything|something|recalls?|recalled|annual|quarterly|current|proxy|statements?|insider|insiders|lately|recently|published|released|issued|make|publish|find|list|show|check|search|monitor|track|tell me|give me|get|look up|what|which|how many|any|all|new|recent|latest|regulatory|sec|edgar|fda|filings?|filed|files?|submissions?|disclosures?|forms?|reports?|notices?|documents?|mentioning|about|regarding|concerning|relating to|related to|with|for|by|from|on|in|of|has|have|did|does|do|is|are|was|were|there|been|made|submit(?:ted)?|the|a|an|and|or|company|its?|over|during|within|past|last|period|months?|years?|days?|weeks?|quarters?|since|this|today|yesterday|between|to|\d+)\b/gi;

const today = (now) => new Date(now).toISOString().slice(0, 10);
const list = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join("; ")}; and ${items.at(-1)}`);
const span = ([first, last], now) => (first === last ? `on ${first}` : last === today(now) ? `since ${first}` : `from ${first} to ${last}`);
const plural = (count, word) => `${count.toLocaleString("en")} ${word}${count === 1 ? "" : "s"}`;

// The name in a question, when the entity field holds a sentence.
export function nameIn(text) {
  text = text.replace(/\b(?:10-?[kq]t?|8-?k|6-?k|20-?f|s-?\d|13-?[dfg]|def ?14a|424b\d?|form \d+)(?:\/a)?s?\b/gi, " ");
  const proper = text.match(/\b(?:did|does|has|have|by|from|for|about|on|of|mentioning|is)\s+((?:[A-Z0-9][\w&.'’-]*\s?(?:(?:of|and|&|the|de)\s)?){1,6})/)?.[1]?.replace(/['’]s\b.*$/, "").trim().replace(/[?.,;:]+$/, "");
  if (proper && !/^(?:SEC|EDGAR|FDA|Form|The|Any|Q[1-4]|10-|8-)/.test(proper)) return proper;
  return text.replace(/['’]s\b/g, "").replace(/[?.,;:"]/g, " ").replace(NOISE, " ").replace(/\s+/g, " ").trim();
}

const UP_TO_DATE = /\b(?:up[- ]to[- ]date|current(?:ly)?|currency|timely|on time|caught up|compliant|delinquent|overdue|late|behind|missed|good standing)\b.{0,50}\b(?:filings?|reports?|reporting|disclosures?|sec|edgar|10-?[kq])\b|\b(?:filings?|reporting|reports?)\b.{0,40}\b(?:up[- ]to[- ]date|currency|current as of|timely|on time|delinquent|overdue|late|behind|compliant)\b/i;
const NOT_THAT = /\bcurrent reports?\b|\blate(?:st|ly)\b/gi;
const PERIODIC = /^(?:10-K|10-KT|10-Q|10-QT|20-F|40-F)$/;

// Whether a company has filed every periodic report due by a day, from the period its newest one covers.
export function standing(filings, day) {
  const [newest] = filings.filter(({ form, covers, date }) => PERIODIC.test(form) && covers && date <= day).sort((a, b) => b.covers.localeCompare(a.covers) || b.date.localeCompare(a.date));
  if (!newest) return null;
  const annual = filings.filter(({ form, covers }) => /^(?:10-KT?|20-F|40-F)$/.test(form) && covers).map(({ covers }) => covers).sort().at(-1);
  const foreign = /^(?:20|40)-F$/.test(newest.form);
  const next = addDays(newest.covers, foreign ? 365 : 91);
  // A quarter ending near the last fiscal year end is reported in the 10-K, which may take 90 days. A 10-Q may take 45.
  const yearEnd = foreign || (annual && Math.abs(((Date.parse(next) - Date.parse(annual)) / 86_400_000) % 365) < 25 && next > annual) || (annual && Math.abs((((Date.parse(next) - Date.parse(annual)) / 86_400_000) % 365) - 365) < 25);
  const due = addDays(next, foreign ? 120 : yearEnd ? 90 : 45);
  return { newest, next, due, kind: foreign ? newest.form : yearEnd ? "10-K" : "10-Q", current: day <= addDays(due, 5), notice: filings.find(({ form, date }) => /^NT 10-?[KQ]|^NT 20-?F/.test(form) && date > newest.date && date <= day) ?? null };
}

const asksLinks = (question) => /\baccession\b|\burls?\b|\blinks?\b|\bsource\b|\bcit(?:e|ation)s?\b/i.test(question);
const where = ({ number, url }) => `, accession number ${number}${url ? `, ${url}` : ""}`;

// The newest of each kind of filing asked for, then the dates of the rest.
function severalForms({ legal, tickers, all, forms, range, now, lead, question }) {
  const groups = forms.map(([, pattern, code]) => ({ code: code === "4" ? "insider form" : code, found: all.filter((one) => pattern.test(one.form)) }));
  const kept = groups.filter(({ found }) => found.length > 0);
  const total = all.filter((one) => forms.some(([, pattern]) => pattern.test(one.form)));
  const who = `${legal}${tickers.length ? ` (${tickers[0]})` : ""}`;
  const none = groups.filter(({ found }) => found.length === 0).map(({ code }) => code);
  if (!kept.length) return body(legal, range, 0, [], `${lead ? "No, " : ""}${who} has made no ${none.join(" or ")} filing with the SEC ${span(range, now)}.`);
  const parts = kept.map(({ code, found: [newest, ...rest] }) => `The latest ${code} is the ${newest.title.replace(/^\S+(?: \d+\w)? /, "").replace(/^\((.*)\)$/, "$1")} filed on ${newest.date}${newest.covers ? ` for the period ended ${newest.covers}` : ""}${where(newest)}.${rest.length ? ` Earlier: ${rest.slice(0, 6).map((one) => `${one.date}${asksLinks(question) && rest.length < 5 ? ` (${one.number})` : ""}`).join(", ")}${rest.length > 6 ? ` and ${rest.length - 6} more` : ""}.` : ""}`);
  const first = kept.map(({ found }) => found[0]);
  return body(legal, range, total.length, [...first, ...total.filter((one) => !first.includes(one))], `${lead ? "Yes, " : ""}${who} has made ${plural(total.length, "such filing")} with the SEC ${span(range, now)}: ${list(kept.map(({ code, found }) => `${found.length} ${code}`)).replaceAll(";", ",")}.${none.length ? ` There is no ${none.join(" or ")}.` : ""} ${parts.join(" ")} All are on SEC EDGAR.`);
}

const asksNewest = (question) => /\b(?:latest|newest|most recent|last)\b(?! \d+\b(?!-)| (?:few|couple|week|month|quarter|year))/i.test(question);
const asksWhen = (question) => /\b(?:when|what date|which date|what day|which day)\b[^.?!]*\b(?:latest|last|newest|most recent(?:ly)?)\b|\b(?:date|day) of (?:its|the|their|\S+) (?:latest|last|newest|most recent)\b|\b(?:latest|newest|most recent) [^.?!]*\bwhen\b/i.test(question);
const asksWhether = (question) => /^\W*(?:did|has|have|is|are|was|were|does|any)\b|[.!?]\s*(?:did|has|have|is|are)\b/i.test(question);

function body(entity, range, count, filings, answer) {
  const shown = filings.slice(0, SHOWN);
  return { entity, filing_count: count, filings: shown.map(({ title, date }) => `${date} ${title}`), urls: shown.map(({ url }) => url ?? ""), ...(shown.some(({ number }) => number) ? { accession_numbers: shown.map(({ number }) => number ?? "") } : {}), period_start: range[0], period_end: range[1], answer };
}

export async function searchFilings({ entity, period = "", question = "" }, now = Date.now()) {
  const day = today(now);
  const range = readPeriod(period, day) ?? readPeriod(question, day) ?? readPeriod(entity, day) ?? [addDays(day, -365), day];
  if (range[0] > day) throw badInput("That period is in the future.");
  const sentence = entity.trim().split(/\s+/).length > 6 || /\?/.test(entity) || FORMS.some(([pattern]) => pattern.test(entity) && entity.trim().includes(" "));
  const name = (sentence ? nameIn(entity) : entity.replace(/\b(?:sec|regulatory|edgar)\s+filings?\b|\bfilings?\b/gi, " ").replace(/\s+/g, " ").trim()) || nameIn(question);
  if (!name) throw badInput("Name the company, product or topic to search for.");
  const text = `${question} ${entity} ${period}`;
  const forms = FORMS.filter(([pattern]) => pattern.test(text));
  const [form] = forms;
  const recall = /\brecall/i.test(text);
  let down = null;
  const company = recall ? null : await findCompany(name.replace(/\b(?:10-?k|10-?q|8-?k|s-?1|form \d+)s?\b/gi, " ").replace(/\s+/g, " ").trim()).catch((error) => { down = error; return null; });
  const lead = asksWhether(question);
  if (company && UP_TO_DATE.test(text.replace(NOT_THAT, " "))) {
    const { name: legal, tickers, filings: all } = await companyFilings(company, [addDays(range[1], -800), range[1]]);
    const found = standing(all, range[1]);
    if (found) {
      const { newest, due, kind, current, notice } = found;
      const who = `${legal}${tickers.length ? ` (${tickers[0]})` : ""}`;
      const recent = all.filter(({ form }) => PERIODIC.test(form));
      return body(legal, range, recent.length, recent, `${current ? "Yes, " : "No, "}${who} ${current ? "is" : "is not"} current in its periodic SEC filings as of ${range[1]}. Its newest is the ${newest.form} for the period ended ${newest.covers}, filed ${newest.date}. The next one, a ${kind}, ${current ? "is" : "was"} due by about ${due}.${notice ? ` It filed a ${notice.form} notice of a late report on ${notice.date}.` : ""}`);
    }
  }
  if (company) {
    const { name: legal, tickers, filings: all } = await companyFilings(company, range);
    const topic = form ? null : TOPICS.find(([pattern]) => pattern.test(text));
    if (forms.length > 1) return severalForms({ legal, tickers, all, forms, range, now, lead, question });
    const main = form ? all.filter((one) => form[1].test(one.form)) : topic ? all.filter(({ title }) => topic[1].test(title)) : all;
    const who = `${legal}${tickers.length ? ` (${tickers[0]})` : ""}`;
    const kind = form ? `${form[3]} filing` : topic?.[2] === "results" ? "results filing" : "filing";
    const about = topic && topic[2] !== "results" ? ` about a ${topic[2]}` : "";
    if (!main.length) return body(legal, range, 0, [], `${lead ? "No, " : ""}${who} has made no ${kind}${about} with the SEC ${span(range, now)}.`);
    const insider = main.filter((one) => INSIDER.test(one.form)).length;
    const own = main.filter((one) => !INSIDER.test(one.form));
    const linked = asksLinks(question);
    const said = (one) => `${one.title} on ${one.date}${linked ? where(one) : ""}`;
    const mixed = !form && !topic && insider > 0 && own.length > 0;
    const newest = mixed ? `The newest is ${said(main[0])}. ${plural(insider, "of them is an insider share form").replace(/s$/, "").replace(/^(\S+) of them is an (.*)$/, insider === 1 ? "$1 of them is an $2" : "$1 of them are $2s")}. ${own.length > 1 ? own.length > 5 ? `The other ${own.length.toLocaleString("en")} are company filings, and the 5 newest are ${list(own.slice(0, 5).map(said))}` : `The other ${own.length}, newest first: ${list(own.map(said))}` : `The other is ${said(own[0])}`}` : main.length > 1 ? `${main.length > 5 ? "The 5 newest" : "Newest first"}: ${list(main.slice(0, 5).map(said))}` : `It is ${/^8/.test(main[0].title) ? "an" : "a"} ${said(main[0])}`;
    // The company's own filings and their links come before insider share forms.
    return body(legal, range, main.length, mixed ? [...own, ...main.filter((one) => INSIDER.test(one.form))] : main, `${asksWhen(question) || (asksNewest(question) && !lead) ? `The latest${form ? ` ${form[2]}` : ""} was filed on ${main[0].date}: ${main[0].title}${main[0].covers && PERIODIC.test(main[0].form) ? ` for the period ended ${main[0].covers}` : ""}${main[0].number ? where(main[0]) : ""}. ` : lead ? "Yes, " : ""}${who} has made ${plural(main.length, kind)}${about} with the SEC ${span(range, now)}. ${newest}.`);
  }
  const topic = name.replace(/["]/g, "").replace(recall ? /\b(?:products?|recalls?|recalled)\b/gi : /$^/, " ").replace(/\s+/g, " ").trim() || name;
  const steps = await Promise.allSettled([recall ? recalls(topic, range) : registerDocuments(topic, range), recall ? registerDocuments(topic, range) : mentions(topic, range, form?.[2])]);
  const good = steps.map(({ status, value }) => (status === "fulfilled" ? value : null));
  if (!good.some(Boolean)) throw down ?? unavailable("The filing registers did not answer. Try again shortly.");
  const [head, tail] = good;
  const labels = recall ? ["FDA recall report", "Federal Register document"] : ["Federal Register document", "company filing"];
  const groups = [head, tail].map((group, i) => ({ group, label: labels[i] })).filter(({ group }) => group?.count > 0);
  const count = groups.reduce((sum, { group }) => sum + group.count, 0);
  if (!count) return body(topic, range, 0, [], `${lead ? "No, " : ""}no filing mentions ${topic} ${span(range, now)}. I searched the Federal Register, ${recall ? "FDA recalls" : "the text of SEC filings"} and SEC company names.`.replace(/^no/, "No"));
  const mixed = groups.flatMap(({ group }) => group.filings.slice(0, 6));
  if (!recall) mixed.sort((a, b) => b.date.localeCompare(a.date));
  const tally = groups.map(({ group, label }) => `${group.more ? "over " : ""}${plural(group.count, label)}`).join(" and ");
  const filer = lead && !recall && !/\b(?:about|mention\w*|on|regarding|concerning|related|relating|for|there)\b/i.test(question) && /\b(?:file[ds]?|submit\w*|made|disclos\w*|report\w*)\b/i.test(question);
  return body(topic, range, count, mixed, `${filer ? `No company files with the SEC under the name ${topic}, as far as its register shows. ` : lead ? "Yes, " : ""}${tally} mention ${topic} ${span(range, now)}. Newest first: ${list(mixed.slice(0, 4).map(({ title, date }) => `${title}, ${date}`))}.`);
}
