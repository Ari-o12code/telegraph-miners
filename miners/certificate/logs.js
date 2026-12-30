import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";

const LOGS = "api.certspotter.com";

// Whether Cloudflare serves the host over HTTPS, with no complaint about the site behind it.
async function behindCloudflare(host) {
  const response = await fetch(`https://${host}/`, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(8000), headers: { "user-agent": "telegraph-miners/0.1" } }).catch(() => null);
  await response?.body?.cancel();
  return Boolean(response?.headers.get("cf-ray")) && !(response.status >= 520 && response.status <= 530);
}

// The newest certificate for a host in the public logs that is in date and not revoked.
async function newest(host, now, pauses) {
  const query = new URLSearchParams({ domain: host, include_subdomains: "false", match_wildcards: "true" });
  query.append("expand", "issuer");
  const { data } = await whenFree(() => fetchJson(`https://${LOGS}/v1/issuances?${query}`, { name: "The certificate logs", hosts: [LOGS], timeoutMs: 8000, cf: edgeCache(3600) }), pauses);
  const current = (Array.isArray(data) ? data : []).filter(({ not_before: from, not_after: to, revoked, server_auth: web }) => Date.parse(from) <= now && Date.parse(to) > now && revoked !== true && web !== false).sort((a, b) => Date.parse(b.not_before) - Date.parse(a.not_before))[0];
  if (!current) return null;
  return { until: current.not_after.slice(0, 10), from: current.not_before.slice(0, 10), issuer: String(current.issuer?.friendly_name ?? "a public authority").replace(/[^\p{L}\p{N} .,'&()-]/gu, "").slice(0, 60) };
}

// The direct check can't read dates or the issuer, so the logs add them when they answer.
export async function withDates(found, now = Date.now()) {
  if (found.reason !== "trusted") return found;
  const latest = await newest(found.host, now, []).catch(() => null);
  if (!latest) return found;
  const left = Math.round((Date.parse(latest.until) - now) / 86_400_000);
  return { ...found, valid_until: latest.until, issuer: latest.issuer, answer: `${found.answer} The newest certificate for it in the public logs is from ${latest.issuer}, issued on ${latest.from} and valid until ${latest.until}, ${left} ${left === 1 ? "day" : "days"} from now.` };
}

// For a host behind Cloudflare: does it answer over HTTPS, and do the public
// certificate logs hold a trusted, unexpired and unrevoked certificate for it?
export async function fromLogs(host, now = Date.now()) {
  if (!(await behindCloudflare(host))) return null;
  const latest = await newest(host, now, [1500, 4000]);
  if (!latest) return null;
  const { until, issuer } = latest;
  return {
    host, certificate_valid: true, reason: "in_public_logs", valid_until: until, issuer,
    answer: `Yes. ${host} answers over HTTPS, and the public certificate logs show a trusted certificate for it from ${issuer}, in date until ${until}. The site is behind Cloudflare, so I read the logs and not the certificate itself.`,
  };
}
