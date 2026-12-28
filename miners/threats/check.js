import { badInput, notCovered, unavailable } from "../../lib/errors.js";
import { isIpv4, isPublicAddress, parseName } from "../domain/names.js";
import { blockedName, blocklistDe, dshield, inBlock, knownMalware, loadFeodo, loadOpenPhish, loadSpamhaus } from "./lists.js";

const HOUR = 3_600_000;
const HASH = /^(?:[0-9a-f]{32}|[0-9a-f]{40}|[0-9a-f]{64})$/;
const HASH_KIND = { 32: "MD5", 40: "SHA-1", 64: "SHA-256" };

// Reports often write addresses as hxxp://bad[.]example so nobody clicks them.
export const refang = (text) => text.trim().replace(/^h(?:xx|tt)p(s?)(?::|\[:\])\/\//i, "http$1://").replace(/\[\.\]|\(\.\)|\[dot\]/gi, ".").replace(/\[:\]/g, ":");

export function parseUrl(text) {
  const plain = refang(text);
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

export function parseIndicator(text) {
  const plain = refang(text).replace(/^(?:md5|sha-?1|sha-?256|hash|ip|domain|url)\s*[:=]\s*/i, "");
  const hash = plain.toLowerCase();
  if (HASH.test(hash)) return { kind: "hash", value: hash };
  if (isIpv4(plain)) return { kind: "ip", value: plain };
  if (/^[0-9a-f:]+$/i.test(plain) && plain.split(":").length > 2) throw notCovered("I check IPv4 addresses, not IPv6.");
  if (/^https?:\/\//i.test(plain) || plain.includes("/")) return { kind: "url", value: parseUrl(plain) };
  if (/^[^@\s]+@[^@\s]+$/.test(plain) || !plain.includes(".")) throw badInput("Send an IPv4 address, a domain, a web address or a file hash.");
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

const list = (items) => items.map(({ name }) => name).join(", ");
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

export async function checkIndicator({ indicator }, keep, now = Date.now()) {
  const target = parseIndicator(indicator);
  if (target.kind === "hash") return checkHash({ indicator });
  const value = target.kind === "url" ? target.value.href : target.value;
  if (target.kind === "ip" && !isPublicAddress(target.value)) throw notCovered(`${target.value} is a private or reserved address, so no public list covers it.`);
  const host = target.kind === "url" ? target.value.hostname : target.value;
  const { answers, hits } = isIpv4(host) ? await checkIp(host, keep, now) : await checkName(host, keep, target.kind === "url" ? target.value : null);
  const notes = answers.flatMap((answer) => answer.notes ?? []);
  return {
    indicator: value, type: target.kind, malicious: hits.length > 0, listed_by: hits.map(({ name }) => name), checked: answers.map(({ name }) => name), checked_at: stamp(),
    answer: hits.length > 0 ? `Yes. ${value.slice(0, 120)} is listed as malicious by ${list(hits)}.` : `No. ${value.slice(0, 120)} is not on ${list(answers)}. ${notes.length ? `It is listed as ${notes[0]}, which is not abuse by itself. ` : ""}${CLEAN}`,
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
    Safe: `Not on ${list(answers)}. ${CLEAN}`,
  }[verdict];
  return { url: url.href, verdict, detections: hits.length, listed_by: hits.map(({ name }) => name), checked: answers.map(({ name }) => name), summary, checked_at: stamp(), answer: `${verdict}. ${hits.length} of ${answers.length} threat lists flag ${url.href.slice(0, 120)}. ${summary}` };
}
