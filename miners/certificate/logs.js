import { edgeCache, fetchJson } from "../../lib/upstream.js";
import { isTrusted } from "../domain/certificate.js";
import { resolve } from "../domain/dns.js";
import { inBlock } from "../threats/lists.js";

const LOGS = "api.certspotter.com";
// Cloudflare's published ranges. A Worker can't open a direct connection to these.
const CLOUDFLARE = ["173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13", "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22"];

// For a host behind Cloudflare: does it answer over HTTPS, and do the public
// certificate logs hold a trusted, unexpired and unrevoked certificate for it?
export async function fromLogs(host, now = Date.now()) {
  const { records } = await resolve(host, "A");
  if (records.length === 0 || !records.every((address) => CLOUDFLARE.some((block) => inBlock(address, block)))) return null;
  if ((await isTrusted(host)) !== true) return null;
  const query = new URLSearchParams({ domain: host, include_subdomains: "false", match_wildcards: "true" });
  query.append("expand", "issuer");
  const { data } = await fetchJson(`https://${LOGS}/v1/issuances?${query}`, { name: "The certificate logs", hosts: [LOGS], cf: edgeCache(3600) });
  const current = (Array.isArray(data) ? data : []).filter(({ not_before: from, not_after: to, revoked, server_auth: web }) => Date.parse(from) <= now && Date.parse(to) > now && revoked !== true && web !== false).sort((a, b) => Date.parse(b.not_before) - Date.parse(a.not_before))[0];
  if (!current) return null;
  const until = current.not_after.slice(0, 10);
  const issuer = String(current.issuer?.friendly_name ?? "a public authority").replace(/[^\p{L}\p{N} .,'&()-]/gu, "").slice(0, 60);
  return {
    host, certificate_valid: true, reason: "in_public_logs", valid_until: until, issuer,
    answer: `Yes. ${host} answers over HTTPS, and the public certificate logs show a trusted certificate for it from ${issuer}, in date until ${until}. The site is behind Cloudflare, so I read the logs and not the certificate itself.`,
  };
}
