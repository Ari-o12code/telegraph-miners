import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";

const LOGS = "api.certspotter.com";

// Whether Cloudflare serves the host over HTTPS, with no complaint about the site behind it.
async function behindCloudflare(host) {
  const response = await fetch(`https://${host}/`, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(8000), headers: { "user-agent": "telegraph-miners/0.1" } }).catch(() => null);
  await response?.body?.cancel();
  return Boolean(response?.headers.get("cf-ray")) && !(response.status >= 520 && response.status <= 530);
}

// For a host behind Cloudflare: does it answer over HTTPS, and do the public
// certificate logs hold a trusted, unexpired and unrevoked certificate for it?
export async function fromLogs(host, now = Date.now()) {
  if (!(await behindCloudflare(host))) return null;
  const query = new URLSearchParams({ domain: host, include_subdomains: "false", match_wildcards: "true" });
  query.append("expand", "issuer");
  const { data } = await whenFree(() => fetchJson(`https://${LOGS}/v1/issuances?${query}`, { name: "The certificate logs", hosts: [LOGS], cf: edgeCache(3600) }), [1500, 4000]);
  const current = (Array.isArray(data) ? data : []).filter(({ not_before: from, not_after: to, revoked, server_auth: web }) => Date.parse(from) <= now && Date.parse(to) > now && revoked !== true && web !== false).sort((a, b) => Date.parse(b.not_before) - Date.parse(a.not_before))[0];
  if (!current) return null;
  const until = current.not_after.slice(0, 10);
  const issuer = String(current.issuer?.friendly_name ?? "a public authority").replace(/[^\p{L}\p{N} .,'&()-]/gu, "").slice(0, 60);
  return {
    host, certificate_valid: true, reason: "in_public_logs", valid_until: until, issuer,
    answer: `Yes. ${host} answers over HTTPS, and the public certificate logs show a trusted certificate for it from ${issuer}, in date until ${until}. The site is behind Cloudflare, so I read the logs and not the certificate itself.`,
  };
}
