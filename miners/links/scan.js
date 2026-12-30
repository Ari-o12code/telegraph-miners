import { badInput, notCovered } from "../../lib/errors.js";
import { fetchJson, fetchText } from "../../lib/upstream.js";
import { isIpv4, isPublicAddress } from "../domain/names.js";
import { parseUrl, refang } from "../threats/check.js";
import { blockedName, inBlock, loadFeodo, loadOpenPhish, loadSpamhaus } from "../threats/lists.js";
import { readAddress, registered } from "./address.js";
import { SHORTENERS } from "./brands.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NEW_DAYS = 30;
const LINK = /\bh(?:tt|xx)ps?(?::|\[:\])\/\/[^\s"'<>]+|(?<![\w@.-])(?:[a-z0-9-]+(?:\.|\[\.\]))+[a-z]{2,}(?::\d+)?(?:\/[^\s"'<>]*)?(?![\w-])/gi;
const RISK = /\b(?:malicious|malware|phish\w*|scam\w*|danger\w*|unsafe|harmful|avoid|block(?:ed)?|suspicious|fake|fraud\w*|risky|threat|infected|compromised|spoof\w*|impersonat\w*|flagged|bad)\b/i;
const FINE = /\b(?:safe|legit\w*|trustworthy|trusted|genuine|clean|okay|ok|fine|harmless|benign|secure|official|real|trust|open|visit|click)\b/i;
const ASKS = /^\W*(?:is|are|was|does|do|did|can|could|should|would|will|has)\b|[.!?,:]\s*(?:is|are|does|do|can|could|should|would|will|has)\b/i;

// The links to judge: the one given, or those the question names.
export function findLinks({ url, question = "" }) {
  const trim = (text) => text.replace(/[.,;:?!)\]}]+$/, "");
  const inText = (text) => [...text.matchAll(LINK)].map(([link]) => trim(link));
  const given = /\s/.test(url.trim()) ? inText(url) : [trim(url.trim())];
  const named = inText(question);
  const links = [...new Set((named.length > given.length ? named : given).map((link) => parseUrl(refang(link)).href))];
  if (links.length === 0) throw badInput("Send a web address, for example https://example.com/page.");
  return links.slice(0, 3).map((link) => new URL(link));
}

// Where a short link leads, read from its redirect and never opened.
async function unshorten(url) {
  if (!SHORTENERS.has(url.hostname) || url.pathname.length < 2) return null;
  try {
    const response = await fetch(`https://${url.hostname}${url.pathname}${url.search}`, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(5000) });
    await response.body?.cancel();
    const next = new URL(response.headers.get("location"), url);
    return /^https?:$/.test(next.protocol) && next.hostname !== url.hostname ? parseUrl(next.href) : null;
  } catch {
    return null;
  }
}

async function loadServers() {
  const { data } = await fetchJson("https://data.iana.org/rdap/dns.json", { name: "IANA", hosts: ["data.iana.org"] });
  return new Map(data.services.flatMap(([ends, urls]) => ends.map((end) => [end, urls.find((link) => link.startsWith("https://"))])));
}

// Days since a domain was registered, or null when its registry doesn't say.
async function ageOf(host, keep, now) {
  const name = registered(host);
  const server = (await keep("rdap", 7 * DAY, loadServers)).get(name.split(".").at(-1));
  if (!server) return null;
  const base = new URL(server);
  const { status, data } = await fetchJson(new URL(`domain/${name}`, base).href, { name: "The domain registry", hosts: [base.hostname], timeoutMs: 6000, moves: 1, maxBytes: 300_000 });
  const since = status === 404 ? null : Date.parse(data?.events?.find(({ eventAction }) => eventAction === "registration")?.eventDate ?? "");
  return since ? Math.floor((now - since) / DAY) : null;
}

const PHISHING = "malware-filter.gitlab.io";
async function loadPhishing() {
  const { text } = await fetchText(`https://${PHISHING}/malware-filter/phishing-filter-domains.txt`, { name: "malware-filter", hosts: [PHISHING] });
  return new Set(text.split("\n").filter((line) => line && !line.startsWith("#")).map((line) => line.trim().toLowerCase()));
}

const same = (one, two) => one.hostname === two.hostname && one.pathname.replace(/\/+$/, "") === two.pathname.replace(/\/+$/, "");
async function onOpenPhish(url, keep) {
  const pages = (await keep("openphish", HOUR / 2, loadOpenPhish)).filter((line) => line.includes(url.hostname)).flatMap((line) => { try { return [new URL(line)]; } catch { return []; } }).filter(({ hostname }) => hostname === url.hostname);
  return { listed: pages.some((page) => same(page, url)), nearby: pages.length > 0 };
}

// Ask each list, and leave out one that doesn't answer.
async function onLists(url, keep) {
  const host = url.hostname;
  const sources = isIpv4(host)
    ? { "Spamhaus DROP": keep("spamhaus", HOUR, loadSpamhaus).then((blocks) => ({ listed: blocks.some((block) => inBlock(host, block)) })), "Feodo Tracker": keep("feodo", HOUR, loadFeodo).then((list) => ({ listed: list.has(host) })), OpenPhish: onOpenPhish(url, keep) }
    : { "Cloudflare's malware-blocking DNS": blockedName(host), OpenPhish: onOpenPhish(url, keep), "the malware-filter phishing list": keep("phishing", 6 * HOUR, loadPhishing).then((names) => ({ listed: names.has(host) || names.has(host.replace(/^www\./, "")) })) };
  const names = Object.keys(sources);
  const results = await Promise.allSettled(Object.values(sources));
  return names.flatMap((name, i) => (results[i].status === "fulfilled" ? [{ name, ...results[i].value }] : []));
}

const old = (days) => (days > 730 ? `${Math.floor(days / 365)} years` : days > 60 ? `${Math.floor(days / 30)} months` : days === 1 ? "1 day" : `${days} days`);
const join = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

async function judge(first, keep, now) {
  const leads = await unshorten(first);
  const url = leads ?? first;
  const ip = isIpv4(url.hostname);
  if (ip && !isPublicAddress(url.hostname)) throw notCovered(`${url.hostname} is a private or reserved address, so only the network it sits on can reach it.`);
  const [lists, age] = await Promise.all([onLists(url, keep), ip ? null : ageOf(url.hostname, keep, now).catch(() => null)]);
  const read = readAddress(url);
  const hits = lists.filter(({ listed }) => listed).map(({ name }) => name);
  const gone = !ip && lists.some(({ exists }) => exists === false);
  const fresh = age !== null && age <= NEW_DAYS;
  const reasons = [
    ...(hits.length ? [`it is listed as a threat by ${join(hits)}`] : []),
    ...read.bad,
    ...(fresh && read.bait && !read.lookalike ? [`its domain is only ${old(age)} old and asks for trust with a word like login or verify`] : []),
    ...(gone && !hits.length ? ["its host name doesn't exist in public DNS, so no real site stands behind it"] : []),
  ];
  const notes = [
    ...(lists.some(({ nearby, listed }) => nearby && !listed) ? ["OpenPhish lists another page on the same host"] : []),
    ...(fresh && !reasons.some((reason) => reason.startsWith("its domain is only")) ? [`its domain was registered only ${old(age)} ago`] : []),
    ...(!leads && SHORTENERS.has(first.hostname) && first.pathname.length > 1 ? ["it is a short link and I couldn't see where it leads, so check the full address before you open it"] : []),
    ...read.notes,
  ];
  const unsafe = reasons.length > 0;
  const shown = first.href.length > 120 ? `${first.href.slice(0, 117)}...` : first.href;
  const kind = hits.length || read.lookalike ? "phishing or malware" : null;
  const good = [
    ...(read.owner ? [`${registered(url.hostname)} is the real site of that name`] : []),
    ...(lists.length ? [`it is on none of ${lists.length} threat lists (${join(lists.map(({ name }) => name))})`] : []),
    ...(age !== null && !fresh ? [`its domain is ${old(age)} old`] : []),
  ];
  const text = [
    unsafe ? `${shown} is not safe to visit: ${join(reasons)}.${kind ? ` Treat it as ${kind}.` : ""}` : `${shown} looks safe to visit: ${join(good)}.`,
    leads ? `The short link leads to ${leads.href.slice(0, 150)}.` : "",
    notes.length ? `Also note that ${join(notes)}.` : "",
  ].filter(Boolean).join(" ");
  return {
    url: first.href, safe: !unsafe, verdict: hits.length ? "malicious" : unsafe ? "suspicious" : "safe", reasons, notes,
    listed_by: hits, checked: lists.map(({ name }) => name), leads_to: leads?.href ?? null, imitates: read.lookalike?.real ?? null, domain_age_days: age, checked_at: new Date(now).toISOString(), text,
  };
}

// Yes or no, when the question can take one.
function opening(question, safe) {
  if (!ASKS.test(question)) return "";
  const bare = question.replace(LINK, " ");
  const [risk, fine] = [RISK.test(bare), FINE.test(bare.replace(RISK, " ")) && !/\b(?:not|isn't|un)\s?safe\b/i.test(bare)];
  if (risk && /\b(?:safe|legit\w*|benign|clean)\s+or\b|\bor\s+(?:is it\s+)?(?:safe|legit\w*|benign|clean)\b/i.test(bare)) return "";
  if (risk) return safe ? "No. " : "Yes. ";
  return fine ? (safe ? "Yes. " : "No. ") : "";
}

export async function scan(params, keep, now = Date.now()) {
  const links = findLinks(params);
  const results = await Promise.all(links.map((link) => judge(link, keep, now)));
  const [{ text, ...first }] = results;
  if (results.length === 1) return { ...first, answer: `${opening(params.question ?? params.url, first.safe)}${text}` };
  const bad = results.filter(({ safe }) => !safe).length;
  return { ...first, safe: bad === 0, answer: `${bad === 0 ? "All of them look safe" : bad === results.length ? "None of them is safe" : `${bad} of ${results.length} is not safe`}. ${results.map((result) => result.text).join(" ")}` };
}
