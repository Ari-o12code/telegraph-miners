import { notFound, unavailable } from "../../lib/errors.js";
import { fetchJson, fetchText } from "../../lib/upstream.js";

const DAY = 86_400_000;
const FRESH_DAYS = 30;
// Feeds of addresses seen attacking, spamming or running malware. The other feeds list
// scanners, Tor nodes, open resolvers and services, which are not abuse by themselves.
const ABUSE = /^(?:ciarmy|emergincompromised|dshieldssh|forumspam|talos|webiron|cryptowall|dyreza|hesperbot|bebloh|palevo|zeus\w*|feodo\w*|ransomware\w*|malwaredomain\w*|blocklistde\w+)$/;
const CONTEXT = { torexit: "a Tor exit", alltor: "a Tor node", openresolver: "an open DNS resolver" };

const doh = async (host, name, type) => {
  const path = host === "dns.google" ? "/resolve" : "/dns-query";
  const { data } = await fetchJson(`https://${host}${path}?${new URLSearchParams({ name, type })}`, { name: "The DNS service", hosts: [host], headers: { accept: "application/dns-json" }, timeoutMs: 6000, maxBytes: 100_000 });
  if (data?.Status !== 0 && data?.Status !== 3) throw unavailable("The DNS lookup failed. Try again shortly.");
  return { exists: data.Status === 0, records: (data.Answer ?? []).filter(({ type: kind }) => kind === (type === "A" ? 1 : 16)).map((record) => String(record.data).replace(/^"|"$/g, "")) };
};

export async function dshield(address, now) {
  const { data } = await fetchJson(`https://isc.sans.edu/api/ip/${address}?json`, { name: "SANS ISC", hosts: ["isc.sans.edu"], maxBytes: 100_000 });
  if (!data?.ip || typeof data.ip !== "object") throw unavailable("SANS ISC sent an unreadable answer. Try again shortly.");
  const feeds = Object.entries(data.ip.threatfeeds ?? {}).filter(([, feed]) => now - Date.parse(feed?.lastseen ?? "") < FRESH_DAYS * DAY).map(([name]) => name);
  return { listed: feeds.some((name) => ABUSE.test(name)), notes: Object.entries(CONTEXT).filter(([name]) => feeds.includes(name)).map(([, note]) => note).slice(0, 1) };
}

const number = (address) => address.split(".").reduce((total, part) => total * 256 + Number(part), 0);
export const inBlock = (address, cidr) => {
  const [base, bits] = cidr.split("/");
  const size = 2 ** (32 - Number(bits));
  return Math.floor(number(address) / size) === Math.floor(number(base) / size);
};

export async function loadSpamhaus() {
  const { text } = await fetchText("https://www.spamhaus.org/drop/drop_v4.json", { name: "Spamhaus", hosts: ["www.spamhaus.org"], maxBytes: 1_000_000 });
  const blocks = [...text.matchAll(/"cidr":\s*"([\d.]+\/\d+)"/g)].map(([, cidr]) => cidr);
  if (blocks.length < 100) throw unavailable("Spamhaus sent an unreadable list. Try again shortly.");
  return blocks;
}

export async function loadFeodo() {
  const { data } = await fetchJson("https://feodotracker.abuse.ch/downloads/ipblocklist.json", { name: "Feodo Tracker", hosts: ["feodotracker.abuse.ch"], maxBytes: 1_000_000 });
  if (!Array.isArray(data)) throw unavailable("Feodo Tracker sent an unreadable list. Try again shortly.");
  return new Set(data.map((row) => row.ip_address));
}

export async function loadOpenPhish() {
  const { text } = await fetchText("https://raw.githubusercontent.com/openphish/public_feed/refs/heads/main/feed.txt", { name: "OpenPhish", hosts: ["raw.githubusercontent.com"], maxBytes: 1_000_000 });
  const urls = text.split("\n").filter((line) => /^https?:\/\//.test(line));
  if (urls.length === 0) throw unavailable("OpenPhish sent an unreadable list. Try again shortly.");
  return urls;
}

export const blocklistDe = async (address) => (await doh("cloudflare-dns.com", `${address.split(".").reverse().join(".")}.bl.blocklist.de`, "A")).records.some((ip) => ip.startsWith("127."));

// Cloudflare's malware-blocking resolver answers 0.0.0.0 for names it blocks.
export async function blockedName(name) {
  const [filtered, open] = await Promise.all([doh("security.cloudflare-dns.com", name, "A"), doh("cloudflare-dns.com", name, "A")]);
  return { listed: filtered.records.includes("0.0.0.0") && !open.records.includes("0.0.0.0"), exists: open.exists };
}

// Team Cymru's registry returns "<last seen> <share of scanners that detect it>".
export async function knownMalware(hash) {
  const label = hash.length === 64 ? `${hash.slice(0, 32)}.${hash.slice(32)}` : hash;
  const ask = (host) => doh(host, `${label}.hash.cymru.com`, "TXT");
  const { records } = await ask("cloudflare-dns.com").catch(() => ask("dns.google"));
  const found = records.map((record) => record.match(/^(\d{9,11}) (\d{1,3})$/)).find(Boolean);
  return found ? { seen: new Date(Number(found[1]) * 1000).toISOString(), detection: Number(found[2]) } : null;
}

const CVE_PROGRAM = "cveawg.mitre.org";

// CISA adds what it knows about attacks to the CVE Program's public records.
export async function exploited(id) {
  const { status, data } = await fetchJson(`https://${CVE_PROGRAM}/api/cve/${id}`, { name: "The CVE Program", hosts: [CVE_PROGRAM] });
  if (status === 404 || data?.cveMetadata?.state !== "PUBLISHED") throw notFound(`The CVE Program has no published record of ${id}.`);
  const notes = (data.containers?.adp ?? []).flatMap(({ metrics }) => metrics ?? []).map(({ other }) => other);
  const since = notes.find((note) => note?.type === "kev")?.content?.dateAdded;
  const exploitation = notes.find((note) => note?.type === "ssvc")?.content?.options?.map(({ Exploitation }) => Exploitation).find(Boolean)?.toLowerCase() ?? null;
  return { used: Boolean(since) || exploitation === "active", since: /^\d{4}-\d{2}-\d{2}$/.test(since ?? "") ? since : null, exploitation };
}
