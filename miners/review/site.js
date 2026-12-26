import { badInput, unavailable } from "../../lib/errors.js";
import { requirePublic } from "../domain/certificate.js";
import { isIpv4, parseName } from "../domain/names.js";

const TIMEOUT_MS = 8000;
const MAX_HOPS = 3;

export function parseSite(text) {
  const url = text.match(/\bhttps?:\/\/[^\s"'<>]+/i)?.[0];
  // A web address inside a piece of code is not a site to review.
  if (url) return /[;{}()=<>]/.test(text.replace(url, "")) ? null : parseName(url, "target");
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

async function load({ host, path }) {
  if (isIpv4(host) || !host.includes(".")) throw badInput("Give a public host name like example.com.");
  if (!(await requirePublic(host))) throw badInput(`${host} has no address in public DNS.`);
  try {
    const response = await fetch(`https://${host}${path}`, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "user-agent": "telegraph-miners/0.1", accept: "text/html" } });
    await response.body?.cancel();
    return response;
  } catch {
    throw unavailable(`I couldn't load ${host} over HTTPS, so I can't tell.`);
  }
}

const withoutWww = (host) => host.replace(/^www\./, "");

// Follow a home page only within the same site: its bare and www names.
function nextPage({ host, path }, response) {
  if (![301, 302, 303, 307, 308].includes(response.status)) return null;
  try {
    const next = new URL(response.headers.get("location"), `https://${host}${path}`);
    const sameSite = withoutWww(next.hostname) === withoutWww(host);
    return next.protocol === "https:" && next.port === "" && sameSite ? { host: next.hostname, path: next.pathname + next.search } : null;
  } catch {
    return null;
  }
}

// Plain GETs of the home page. Nothing else on the host is touched.
export async function reviewSite(start) {
  let page = { host: start, path: "/" };
  let response = await load(page);
  for (let hop = 1; hop < MAX_HOPS; hop += 1) {
    const next = nextPage(page, response);
    if (!next) break;
    page = next;
    response = await load(page);
  }
  const { host } = page;
  if (response.status === 526) throw unavailable(`A certificate check failed on the way to ${host}, so I couldn't load its page to review it.`);
  if (response.status >= 300) throw unavailable(`${host} answered with status ${response.status} and not a page, so I can't review it. If it redirects, ask about the address it goes to.`);
  const found = readHeaders(response.headers);
  const verdict = found.length === 0 ? "Secure" : "Needs changes";
  const summary = found.length === 0
    ? `The home page of ${host} sends the four protective headers I check. I did not test the site itself.`
    : `The home page of ${host} lacks ${found.length} of the four protections I check: ${found.map(({ title }) => title).join("; ")}. I did not test the site itself.`;
  return { kind: "site", verdict, vulnerability_count: found.length, issues: found.map(({ id }) => id), summary, source: "response headers", answer: `${found.length}. ${verdict}. ${summary}` };
}
