import { badInput, unavailable } from "../../lib/errors.js";
import { requirePublic } from "../domain/certificate.js";
import { isIpv4, parseName } from "../domain/names.js";

const TIMEOUT_MS = 8000;

export function parseSite(text) {
  const url = text.match(/\bhttps?:\/\/[^\s"'<>]+/i)?.[0];
  if (url) return parseName(url, "target");
  const bare = text.trim().replace(/^(?:the )?(?:site|website|host|domain)\s+/i, "");
  return /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(bare) ? parseName(bare, "target") : null;
}

export function readHeaders(headers) {
  const found = [];
  const add = (id, title) => found.push({ id, title });
  const policy = headers.get("content-security-policy") ?? "";
  const age = Number(headers.get("strict-transport-security")?.match(/max-age\s*=\s*"?(\d+)/i)?.[1] ?? 0);
  if (age < 15_552_000) add("CWE-319", "HTTPS is not enforced for returning visitors");
  if (!policy) add("CWE-693", "no content security policy");
  if (!/frame-ancestors/i.test(policy) && !/^(deny|sameorigin)$/i.test(headers.get("x-frame-options") ?? "")) add("CWE-1021", "the page can be framed by other sites");
  if (!/nosniff/i.test(headers.get("x-content-type-options") ?? "")) add("CWE-693", "browsers may guess file types");
  return found;
}

// One plain GET of the home page. Nothing else on the host is touched.
export async function reviewSite(host) {
  if (isIpv4(host) || !host.includes(".")) throw badInput("Give a public host name like example.com.");
  if (!(await requirePublic(host))) throw badInput(`${host} has no address in public DNS.`);
  let response;
  try {
    response = await fetch(`https://${host}/`, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "user-agent": "telegraph-miners/0.1", accept: "text/html" } });
    await response.body?.cancel();
  } catch {
    throw unavailable(`I couldn't load ${host} over HTTPS, so I can't tell.`);
  }
  if (response.status >= 300) throw unavailable(`${host} answered with status ${response.status} and not a page, so I can't review it. If it redirects, ask about the address it goes to.`);
  const found = readHeaders(response.headers);
  const verdict = found.length === 0 ? "Secure" : "Needs changes";
  const summary = found.length === 0
    ? `The home page of ${host} sends the four protective headers I check. I did not test the site itself.`
    : `The home page of ${host} lacks ${found.length} of the four protections I check: ${found.map(({ title }) => title).join("; ")}. I did not test the site itself.`;
  return { kind: "site", verdict, vulnerability_count: found.length, issues: found.map(({ id }) => id), summary, source: "response headers", answer: `${found.length}. ${verdict}. ${summary}` };
}
