import { badInput, notCovered, unavailable } from "../../lib/errors.js";
import { isIpv4, isPublicAddress, parseName } from "../domain/names.js";
import { GROUPS, MALWARE } from "./known.js";
import { blockedName, exploited, blocklistDe, dshield, inBlock, knownMalware, loadFeodo, loadOpenPhish, loadSpamhaus } from "./lists.js";

const HOUR = 3_600_000;
const HASH = /^(?:[0-9a-f]{32}|[0-9a-f]{40}|[0-9a-f]{64})$/;
const CVE = /^CVE-\d{4}-\d{4,7}$/i;
const HASH_KIND = { 32: "MD5", 40: "SHA-1", 64: "SHA-256" };

// Reports often write addresses as hxxp://bad[.]example so nobody clicks them.
export const refang = (text) => text.trim().replace(/^h(?:xx|tt)p(s?)(?::|\[:\])\/\//i, "http$1://").replace(/\[\.\]|\(\.\)|\[dot\]/gi, ".").replace(/\[:\]/g, ":");

export function parseUrl(text) {
  const plain = refang(pick(text, [INSIDE[2], INSIDE[3], INSIDE[4]]));
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(plain) ? plain : `https://${plain}`);
  } catch {
    throw badInput("url is not a valid web address.");
  }
  if (!/^https?:$/.test(url.protocol)) throw badInput("url must start with http or https.");
  if (url.hostname.startsWith("[")) throw notCovered("I check web addresses with a name or an IPv4 address.");
  if (!isIpv4(url.hostname)) parseName(url.hostname, "url");
  if (!isIpv4(url.hostname) && !url.hostname.includes(".")) throw badInput("url needs a full host name, for example example.com.");
  return url;
}

const simple = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const readNames = (rows, kind) => rows.trim().split("\n").flatMap((row) => {
  const [id, ...names] = row.split("|");
  return names.map((name) => [simple(name), { id, kind, name: names[0], others: names.slice(1) }]);
});
let names;

// A threat group or malware family by name, or null.
export function knownName(text) {
  names ??= new Map([...readNames(MALWARE, "malware"), ...readNames(GROUPS, "actor")]);
  const bare = text.trim().replace(/^(?:is|are|who is|what is|has)\s+/i, "").replace(/^(?:the\s+)?(?:threat (?:actor|group)|hacking group|malware|ransomware|actor|group|apt group)\s*[:=]?\s+/i, "").replace(/\s*\?$/, "").replace(/\s+(?:a\s+)?(?:known\s+)?(?:malicious|threat actor|threat group|hacking group|malware|ransomware|threat|group|active)$/i, "").replace(/\s+(?:a|an|the)$/i, "");
  return names.get(simple(text)) ?? names.get(simple(bare)) ?? null;
}

// The one indicator in a sentence.
const INSIDE = [/\b(?:[0-9a-f]{64}|[0-9a-f]{40}|[0-9a-f]{32})\b/i, /\bCVE-\d{4}-\d{4,7}\b/i, /\bh(?:tt|xx)ps?:\/\/[^\s"'<>]+/i, /(?<![\d.])(?:\d{1,3}(?:\.|\[\.\])){3}\d{1,3}(?![\d.])/, /(?<![\w@.-])(?:[a-z0-9-]+(?:\.|\[\.\]))+[a-z]{2,}(?![\w-])/i];
export const pick = (text, patterns = INSIDE) => (/\s/.test(text.trim()) ? patterns.map((pattern) => text.match(pattern)?.[0]).find(Boolean)?.replace(/[.,;?!)]+$/, "") ?? text : text);

export function parseIndicator(raw) {
  const text = pick(raw);
  if (CVE.test(text.trim())) return { kind: "cve", value: text.trim().toUpperCase() };
  const known = knownName(raw);
  if (known) return { kind: known.kind, value: known };
  const plain = refang(text).replace(/^(?:md5|sha-?1|sha-?256|hash|ip|domain|url)\s*[:=]\s*/i, "");
  const hash = plain.toLowerCase();
  if (HASH.test(hash)) return { kind: "hash", value: hash };
  if (isIpv4(plain)) return { kind: "ip", value: plain };
  if (/^[0-9a-f:]+$/i.test(plain) && plain.split(":").length > 2) throw notCovered("I check IPv4 addresses, not IPv6.");
  if (/^https?:\/\//i.test(plain) || plain.includes("/")) return { kind: "url", value: parseUrl(plain) };
  if (/^[^@\s]+@[^@\s]+\.[a-z]+$/i.test(plain)) return { kind: "domain", value: parseName(plain, "indicator") };
  if (!plain.includes(".")) throw badInput("Send an IPv4 address, a domain, a web address or a file hash.");
  return { kind: "domain", value: parseName(plain, "indicator") };
}

// Ask every source. One may be down, but a clean answer needs the rest.
async function gather(sources) {
  const names = Object.keys(sources);
  const results = await Promise.allSettled(Object.values(sources));
  const answers = names.flatMap((name, i) => (results[i].status === "fulfilled" ? [{ name, ...results[i].value }] : []));
  const hits = answers.filter(({ listed }) => listed);
  if (hits.length === 0 && answers.length < Math.max(1, names.length - 1)) throw unavailable("Too few threat lists answered to be sure. Try again shortly.");
  return { answers, hits };
}

const when = async (work, test) => ({ listed: test(await work) });

const checkIp = (address, keep, now) => gather({
  "SANS ISC threat feeds": dshield(address, now),
  "Spamhaus DROP": when(keep("spamhaus", HOUR, loadSpamhaus), (blocks) => blocks.some((cidr) => inBlock(address, cidr))),
  "Feodo Tracker": when(keep("feodo", HOUR, loadFeodo), (list) => list.has(address)),
  "blocklist.de": when(blocklistDe(address), Boolean),
});

const bare = (url) => `${url.hostname}${url.pathname.replace(/\/+$/, "")}${url.search}`.toLowerCase();
const phishing = async (keep, test) => when(keep("openphish", HOUR / 2, loadOpenPhish), (urls) => urls.some((line) => {
  try {
    return test(new URL(line));
  } catch {
    return false;
  }
}));

const checkName = (name, keep, url) => gather({
  "Cloudflare malware-blocking DNS": blockedName(name),
  OpenPhish: phishing(keep, (item) => (url ? bare(item) === bare(url) : item.hostname === name)),
});

const list = (items) => items.map(({ name }) => name).join(", ").replace(/, ([^,]*)$/, " and $1");
const stamp = () => new Date().toISOString();
const CLEAN = "That is not proof it is safe.";

export async function checkHash({ indicator }) {
  const target = parseIndicator(indicator);
  if (target.kind !== "hash") throw badInput("indicator must be an MD5, SHA-1 or SHA-256 file hash.");
  const found = await knownMalware(target.value);
  const kind = HASH_KIND[target.value.length];
  return {
    indicator: target.value, type: kind, malicious: found !== null, detection_pct: found?.detection ?? null, last_seen: found?.seen ?? null, source: "Team Cymru Malware Hash Registry", checked_at: stamp(),
    answer: found
      ? `Yes. That ${kind} hash is known malware: ${found.detection}% of scanners detected it when Team Cymru last saw it, on ${found.seen.slice(0, 10)}.`
      : `No. Team Cymru's malware registry has no record of that ${kind} hash. ${CLEAN}`,
  };
}

function describeKnown(kind, { id, name, others }) {
  const what = kind === "actor" ? "threat group" : "malware family";
  return {
    indicator: name, type: kind, malicious: true, listed_by: ["MITRE ATT&CK"], checked: ["MITRE ATT&CK"], checked_at: stamp(),
    answer: `Yes. ${name} is a ${what} in MITRE ATT&CK (${id})${others.length > 0 ? `, also called ${others.slice(0, 5).join(", ")}` : ""}.`,
  };
}

// For a vulnerability, "malicious" means that attackers are known to use it.
async function checkCve(id) {
  const { used, since, exploitation } = await exploited(id);
  return {
    indicator: id, type: "cve", malicious: used, listed_by: since ? ["CISA Known Exploited Vulnerabilities"] : [], checked: ["CISA data in the CVE Program's record"], exploitation, checked_at: stamp(),
    answer: used
      ? `Yes. ${id} is exploited in real attacks${since ? `: CISA added it to its Known Exploited Vulnerabilities catalog on ${since}` : ", by CISA's assessment"}.`
      : `No. CISA's data in the CVE Program's record shows no known exploitation of ${id}${exploitation === "poc" ? ", though a public proof of concept exists" : ""}. That is not proof that nobody uses it.`,
  };
}

export async function checkIndicator({ indicator }, keep, now = Date.now()) {
  const target = parseIndicator(indicator);
  if (target.kind === "hash") return checkHash({ indicator });
  if (target.kind === "cve") return checkCve(target.value);
  if (target.kind === "actor" || target.kind === "malware") return describeKnown(target.kind, target.value);
  const value = target.kind === "url" ? target.value.href : target.value;
  if (target.kind === "ip" && !isPublicAddress(target.value)) throw notCovered(`${target.value} is a private or reserved address, so no public list covers it.`);
  const host = target.kind === "url" ? target.value.hostname : target.value;
  const { answers, hits } = isIpv4(host) ? await checkIp(host, keep, now) : await checkName(host, keep, target.kind === "url" ? target.value : null);
  const notes = answers.flatMap((answer) => answer.notes ?? []);
  return {
    indicator: value, type: target.kind, malicious: hits.length > 0, listed_by: hits.map(({ name }) => name), checked: answers.map(({ name }) => name), checked_at: stamp(),
    answer: hits.length > 0 ? `Yes. ${value.slice(0, 120)} is listed as malicious by ${list(hits)}.` : `No. ${value.slice(0, 120)} is not listed as malicious. I checked ${list(answers)}. ${notes.length ? `It is listed as ${notes[0]}, which is not abuse by itself. ` : ""}${CLEAN}`,
  };
}

export async function checkUrl({ url: raw }, keep, now = Date.now()) {
  const url = parseUrl(raw);
  const ip = isIpv4(url.hostname);
  if (ip && !isPublicAddress(url.hostname)) throw notCovered(`${url.hostname} is a private or reserved address, so no public list covers it.`);
  const { answers, hits } = ip ? await checkIp(url.hostname, keep, now) : await checkName(url.hostname, keep, url);
  // Another page on the same host being phishing is a warning, not a verdict on this one.
  const nearby = hits.length === 0 && !ip && (await phishing(keep, (item) => item.hostname === url.hostname).catch(() => ({ listed: false }))).listed;
  const gone = !ip && hits.length === 0 && answers.some(({ exists }) => exists === false);
  const verdict = hits.length > 0 ? "Malicious" : nearby ? "Suspicious" : gone ? "Unknown" : "Safe";
  const summary = {
    Malicious: `Listed by ${list(hits)}.`,
    Suspicious: "OpenPhish lists another page on the same host as phishing.",
    Unknown: "The host name does not exist in DNS, so there is no site to judge.",
    Safe: `I checked ${list(answers)}. ${CLEAN}`,
  }[verdict];
  return { url: url.href, verdict, detections: hits.length, listed_by: hits.map(({ name }) => name), checked: answers.map(({ name }) => name), summary, checked_at: stamp(), answer: `${verdict}. ${hits.length} of ${answers.length} threat lists flag ${url.href.slice(0, 120)}. ${summary}` };
}
