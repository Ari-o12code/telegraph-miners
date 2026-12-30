import { badInput, unavailable } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";
import { parseName, reverseName } from "./names.js";

export const TYPES = { A: 1, NS: 2, CNAME: 5, SOA: 6, PTR: 12, MX: 15, TXT: 16, AAAA: 28, SRV: 33, CAA: 257 };
const STATUS = { 0: "NOERROR", 1: "FORMERR", 2: "SERVFAIL", 3: "NXDOMAIN", 5: "REFUSED" };

const RESOLVERS = [
  { name: "Cloudflare DNS", host: "cloudflare-dns.com", path: "/dns-query" },
  { name: "Google Public DNS", host: "dns.google", path: "/resolve" },
];

export function parseType(text) {
  const type = text.trim().toUpperCase().replace(/ RECORDS?$/, "");
  if (!Object.hasOwn(TYPES, type)) throw badInput(`record_type must be one of ${Object.keys(TYPES).join(", ")}.`);
  return type;
}

async function ask(resolver, name, type) {
  const query = new URLSearchParams({ name, type });
  const { data } = await fetchJson(`https://${resolver.host}${resolver.path}?${query}`, {
    name: resolver.name,
    hosts: [resolver.host],
    headers: { accept: "application/dns-json" },
    timeoutMs: 6000,
    maxBytes: 200_000,
  });
  if (!Number.isInteger(data?.Status)) throw unavailable(`${resolver.name} sent an unreadable answer.`);
  // The answer can also hold the CNAMEs on the way, so match the type asked for.
  const records = (data.Answer ?? []).filter((record) => record.type === TYPES[type]).map((record) => String(record.data));
  return { resolver: resolver.name, status: data.Status, records };
}

// Ask both resolvers. They must agree on the status and on whether records exist.
export async function resolve(name, type) {
  const settled = await Promise.allSettled(RESOLVERS.map((resolver) => ask(resolver, name, type)));
  const answers = settled.filter((s) => s.status === "fulfilled").map((s) => s.value);
  if (answers.length === 0) throw unavailable("Neither DNS service answered. Try again shortly.");
  const [first, second] = answers;
  if (second && (first.status !== second.status || first.records.length > 0 !== second.records.length > 0)) {
    throw unavailable(`${first.resolver} and ${second.resolver} disagree about ${name} right now, so I can't tell.`);
  }
  return {
    status: STATUS[first.status] ?? `code ${first.status}`,
    records: first.records,
    checked_with: answers.map((answer) => answer.resolver),
  };
}

const list = (records) => {
  const short = records.reduce((sum, { length }) => sum + Math.min(length, 80), 0) <= 700 ? 12 : 5;
  const shown = records.slice(0, short).map((record) => (record.length > 80 ? `${record.slice(0, 77)}...` : record.replace(/\.$/, "")));
  return shown.join("; ") + (records.length > short ? `; and ${records.length - short} more` : "");
};

export async function lookUpRecord(rawName, rawType) {
  const type = parseType(rawType);
  const name = (type === "PTR" && reverseName(rawName.trim())) || parseName(rawName);
  const { status, records, checked_with } = await resolve(name, type);
  if (status !== "NOERROR" && status !== "NXDOMAIN") {
    throw unavailable(`The DNS lookup for ${name} failed with ${status}, so I can't tell.`);
  }
  const has = records.length > 0;
  let answer = `Yes. ${name} has ${records.length} ${type} record${records.length === 1 ? "" : "s"}: ${list(records)}.`;
  if (!has) answer = status === "NXDOMAIN" ? `No. ${name} does not exist in public DNS.` : `No. ${name} has no ${type} record.`;
  return { name, record_type: type, has_record: has, record_count: records.length, records: records.slice(0, 20), status, checked_with, answer };
}
