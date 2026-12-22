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
  const dmarc = dmarcTxt && readDmarc(dmarcTxt.records);
  const count = asked.records.length;
  const lead = ok
    ? `Yes. The ${label} lookup for ${name} succeeded (NOERROR) with ${count} record${count === 1 ? "" : "s"}.`
    : `No. The ${label} lookup for ${name} returned ${asked.status}.`;
  const spfText = spf ? `SPF: ${spf.verdict}.` : "SPF: couldn't check.";
  let dmarcText = "DMARC: couldn't check.";
  if (dmarc) dmarcText = dmarc.found ? `DMARC: ${dmarc.policy ? `p=${dmarc.policy}` : dmarc.note ?? "no valid policy"}.` : "DMARC: missing.";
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
    answer: `${lead} ${spfText} ${dmarcText}`,
  };
}
