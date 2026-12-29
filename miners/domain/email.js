import { parseType, resolve } from "./dns.js";
import { parseName } from "./names.js";

const unquote = (record) => record.replace(/^"|"$/g, "").replace(/"\s*"/g, "");

export function readSpf(records) {
  const found = records.map(unquote).filter((text) => /^v=spf1(\s|$)/i.test(text));
  if (found.length === 0) return { found: false, verdict: "missing" };
  if (found.length > 1) return { found: true, verdict: "invalid, more than one SPF record" };
  const all = found[0].match(/(?:^|\s)([-~?+]?)all(?:\s|$)/i);
  const meaning = { "-": "strict", "~": "soft fail", "?": "neutral", "+": "allows anyone", "": "allows anyone" };
  if (all) return { found: true, verdict: meaning[all[1]], record: found[0].slice(0, 300) };
  return { found: true, verdict: /redirect=/i.test(found[0]) ? "set by another domain" : "no final rule", record: found[0].slice(0, 300) };
}

export function readDmarc(records) {
  const found = records.map(unquote).filter((text) => /^v=DMARC1\s*(;|$)/i.test(text));
  if (found.length === 0) return { found: false, policy: null };
  if (found.length > 1) return { found: true, policy: null, note: "invalid, more than one DMARC record" };
  const policy = found[0].match(/;\s*p\s*=\s*(none|quarantine|reject)\b/i);
  return { found: true, policy: policy ? policy[1].toLowerCase() : null, record: found[0].slice(0, 300) };
}

// The named lookups people ask for by policy rather than by DNS type.
function target(domain, wanted) {
  const text = wanted.trim().toUpperCase().replace(/ RECORDS?$/, "");
  if (text === "SPF") return { name: domain, type: "TXT", label: "SPF (TXT)" };
  if (text === "DMARC") return { name: domain.startsWith("_dmarc.") ? domain : `_dmarc.${domain}`, type: "TXT", label: "DMARC (TXT)" };
  const type = parseType(wanted);
  return { name: domain, type, label: type };
}

const SPF = { strict: "is strict", "soft fail": "is set to soft fail", neutral: "is neutral", "allows anyone": "lets anyone send", "set by another domain": "is set by another domain", "no final rule": "has no final rule", "invalid, more than one SPF record": "is invalid, because there is more than one" };
// Whether forged mail in the domain's name would be stopped, from its SPF and DMARC records.
function protection(domain, spf, dmarc) {
  const senders = spf === null ? "I couldn't check its SPF record" : spf.found ? `its SPF record ${SPF[spf.verdict]}` : "it has no SPF record";
  if (dmarc === null) return `I couldn't check the DMARC record for ${domain}, and ${senders}.`;
  const from = dmarc.parent ? `the DMARC policy of ${dmarc.parent}` : "its DMARC policy";
  if (dmarc.policy === "reject" || dmarc.policy === "quarantine") return `${domain} is protected against forged senders: ${from} tells receivers to ${dmarc.policy} mail that fails, and ${senders}.`;
  if (dmarc.policy === "none") return `${domain} does not block forged senders: ${from} is "none", which only reports them, and ${senders}.`;
  if (dmarc.found) return `${domain} is not protected by DMARC: its record ${dmarc.note ? "is invalid, because there is more than one" : "sets no valid policy"}, and ${senders}.`;
  if (spf?.found) return `${domain} is only partly protected against forged senders: it has no DMARC record, and ${senders}.`;
  return `${domain} is not protected against forged senders: ${spf ? "it has no SPF record and no DMARC record" : `it has no DMARC record, and ${senders}`}.`;
}

// A subdomain with no DMARC record of its own falls under its parent's.
const parentOf = (domain) => {
  const parts = domain.split(".");
  const size = parts.length > 2 && parts.at(-1).length === 2 && parts.at(-2).length <= 3 ? 3 : 2;
  return parts.length > size ? parts.slice(-size).join(".") : null;
};
async function parentDmarc(domain) {
  const parent = parentOf(domain);
  const found = parent && (await resolve(`_dmarc.${parent}`, "TXT"));
  const dmarc = found && readDmarc(found.records);
  if (!dmarc?.found || dmarc.note) return null;
  const forSubdomains = dmarc.record.match(/;\s*sp\s*=\s*(none|quarantine|reject)\b/i)?.[1].toLowerCase();
  return { ...dmarc, policy: forSubdomains ?? dmarc.policy, parent };
}

const orNull = (promise) => promise.catch(() => null);

export async function checkEmail(rawDomain, rawType) {
  const domain = parseName(rawDomain, "domain");
  const { name, type, label } = target(domain, rawType);
  const base = domain.replace(/^_dmarc\./, "");
  const [asked, txt, dmarcTxt] = await Promise.all([
    resolve(name, type),
    orNull(resolve(base, "TXT")),
    orNull(resolve(`_dmarc.${base}`, "TXT")),
  ]);
  const ok = asked.status === "NOERROR";
  const spf = txt && readSpf(txt.records);
  const own = dmarcTxt && readDmarc(dmarcTxt.records);
  const dmarc = own && !own.found ? (await orNull(parentDmarc(base))) ?? own : own;
  const count = asked.records.length;
  const lookup = ok ? `The ${label} lookup for ${name} succeeded (NOERROR) with ${count} record${count === 1 ? "" : "s"}.` : `The ${label} lookup for ${name} failed with ${asked.status}.`;
  // Questions about TXT, SPF or DMARC are about protection, so that comes first for them.
  const parts = ok && type === "TXT" ? [protection(base, spf, dmarc), lookup] : [lookup, protection(base, spf, dmarc)];
  return {
    domain,
    record_type: type,
    looked_up: name,
    lookup_ok: ok,
    status: asked.status,
    records: asked.records.slice(0, 20),
    spf,
    dmarc,
    checked_with: asked.checked_with,
    answer: (asked.status === "NXDOMAIN" && name === base ? [lookup, `${base} does not exist in public DNS.`] : parts).join(" "),
  };
}
