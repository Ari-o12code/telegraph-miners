import { badInput } from "../../lib/errors.js";
import { lookFromOutside } from "../../lib/outside.js";
import { findTarget, probe, refusal, resolves, statusText, wordsOnly } from "../../lib/probe.js";
import { pageFor, pageNamed, readPage } from "../../lib/statuspages.js";
import { isPublicAddress } from "../domain/names.js";
import { workOut } from "./sums.js";

const IP = /(?<![\w.:/])(?:\d{1,3}\.){3}\d{1,3}(?![\w.])/;
const DOWN = /\b(?:down|offline|unreachable|outages?|not (?:working|responding|loading)|dead|unavailable|crashed|broken)\b/i;
const UP = /\b(?:up|online|reachable|available|running|responding|alive|working|live|accessible|operational)\b/i;
const ASKS = /^\W*(?:is|are|was|does|do|did|can|could|has|have|will)\b|[.!?,:]\s*(?:is|are|does|do|can|has)\b/i;
const PAST = /\b(?:last|past|previous|yesterday|history|historical|this (?:week|month|year)|over the|\d+ days?|since|earlier|ago)\b/i;

// Yes or no, when the question takes one.
export function opening(asked, up) {
  const question = wordsOnly(asked);
  if (!ASKS.test(question)) return "";
  const [down, fine] = [DOWN.test(question), UP.test(question)];
  if (down && fine && /\bor\b/i.test(question)) return "";
  if (down && !/\bnot (?:working|responding|loading)\b/i.test(question) && fine) return "";
  return down === !up ? (down || fine ? "Yes, " : "") : "No, ";
}

// Questions about the connection itself: the server's address, or how long each step takes.
const DEEP = /\b(?:ip|ips|ip address(?:es)?|remote address|resolves? to|handshake|tls|ssl|tcp|ttfb|first byte|dns (?:time|lookup|resolution)|connect(?:ion)? (?:time|latency)|time to connect)\b/i;
const STEPS = { dns: "the DNS lookup took", tcp: "the TCP handshake", tls: "the TLS handshake", firstByte: "the wait for the first byte" };

function connection(found, outside) {
  const best = outside?.filter(({ ok, steps }) => ok && steps).sort((a, b) => (a.steps.tcp ?? 1e9) - (b.steps.tcp ?? 1e9))[0];
  const address = found.find((one) => /^\d+\./.test(one)) ?? found[0] ?? best?.address ?? null;
  const others = [...new Set(found)].filter((one) => one !== address);
  const timed = Object.entries(STEPS).filter(([name]) => best?.steps[name] !== null && best?.steps[name] !== undefined).map(([name, words]) => `${words} ${best.steps[name]} ms`);
  return {
    fields: { remote_ip: address, ip_addresses: [...new Set(found)].slice(0, 8), dns_ms: best?.steps.dns ?? null, tcp_handshake_ms: best?.steps.tcp ?? null, tls_handshake_ms: best?.steps.tls ?? null, first_byte_ms: best?.steps.firstByte ?? null, timed_from: best?.country ?? null },
    line: `${address ? ` Its name resolves to ${address}${others.length > 0 ? ` and ${others.length} other ${others.length === 1 ? "address" : "addresses"}` : ""}.` : ""}${timed.length > 0 ? ` Timed from ${best.country || "an outside probe"}, ${list(timed)}.` : ""}`,
  };
}

const clock = (now) => `${new Date(now).toISOString().slice(0, 16).replace("T", " ")} UTC`;
const list = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

export function pageLine(report) {
  if (!report) return "";
  const troubled = report.troubled.map(({ name, state }) => `${name.slice(0, 40)} (${state})`);
  const open = report.incidents.map(({ title }) => `"${title}"`);
  const all = report.indicator === "none" && !open.length;
  return ` ${report.name}'s status page says ${all ? `"${report.says}"` : `"${report.says}"${troubled.length ? `, with trouble at ${list(troubled.slice(0, 3))}` : ""}${open.length ? `. Open incidents: ${list(open.slice(0, 2))}` : ""}`}.`;
}

async function checkAddress(ip, question, now) {
  if (!isPublicAddress(ip)) throw badInput("That is a private or reserved address, which can't be reached from the internet.");
  const seen = await lookFromOutside("ping", ip);
  if (!seen) return { up: null, status: "unknown", target: ip, http_status: null, response_ms: null, uptime_pct: null, checked_at: new Date(now).toISOString(), answer: `I couldn't get a ping answer for ${ip} at ${clock(now)}, so I can't say whether it is up.` };
  const good = seen.filter(({ ok }) => ok);
  const up = good.length > 0;
  const ms = up ? Math.min(...good.map((one) => one.ms)) : null;
  return { up, status: up ? "up" : "down", target: ip, http_status: null, response_ms: ms, uptime_pct: null, checked_from: seen.map(({ country }) => country), checked_at: new Date(now).toISOString(), answer: `${opening(question, up)}${ip} is ${up ? "up" : "not answering pings"}. ${good.length} of ${seen.length} probes got a reply${up ? `, the fastest in ${ms} ms` : ""}, at ${clock(now)}.${up ? "" : " Some hosts block pings on purpose."}` };
}

const FAILED = { 521: "The server refused the connection", 522: "The connection timed out", 523: "The server can't be reached", 524: "The server accepted the connection and then gave no answer in time", 525: "The secure connection failed, so browsers can't open it either", 526: "Its TLS certificate isn't valid, so browsers refuse to open it" };

export async function checkUptime({ target, question = "" }, now = Date.now()) {
  const text = question.includes(target) ? question : `${question}\n${target}`.trim();
  const sums = workOut(text);
  if (sums) return { target: findTarget(text)?.hostname ?? null, http_status: null, response_ms: null, ...sums, checked_at: null };
  let url = findTarget(target) ?? findTarget(question);
  const ip = url && !/^\d+(?:\.\d+){3}$/.test(url.hostname) ? null : text.match(IP)?.[0] ?? null;
  if (ip) return checkAddress(ip, question || target, now);
  const named = url ? null : pageNamed(target) ?? pageNamed(question);
  if (!url && named) url = new URL(`https://${named.hosts[0]}`);
  if (!url) throw badInput("Name the website or server to check, such as example.com.");
  const barred = refusal(url);
  if (barred) throw badInput(barred);
  const page = named ?? pageFor(url.hostname);
  const deep = DEEP.test(wordsOnly(question));
  const addresses = [];
  const [seen, exists, report, timed] = await Promise.all([probe(url), resolves(url.hostname, addresses), page ? readPage(page).catch(() => null) : null, deep ? lookFromOutside("http", url.href).catch(() => null) : null]);
  const quiet = seen.status === 0 || seen.status >= 500;
  // Many sites turn a data centre away and still serve everyone else.
  const turned = [401, 403, 429].includes(seen.status);
  const outside = (quiet || turned) && exists !== false ? timed ?? await lookFromOutside("http", url.href) : null;
  const elsewhere = (outside?.filter(({ ok, status }) => ok && (quiet || (status >= 200 && status < 400))) ?? []).sort((a, b) => a.status - b.status);
  const up = !quiet || elsewhere.length > 0;
  const status = up ? "up" : "down";
  // Codes from 520 up are Cloudflare's for a server that never answered, so they aren't the site's own.
  const failed = elsewhere.length === 0 && seen.status >= 520 && seen.status <= 530;
  const http = elsewhere[0]?.status ?? (failed ? null : seen.status || null);
  const ms = elsewhere.length ? Math.min(...elsewhere.map((one) => one.ms)) : failed ? null : seen.ms;
  const where = url.pathname === "/" && !url.search ? url.hostname : url.href;
  const guarded = [401, 403, 429].includes(http) ? ", so the server is running but turns this check away" : http === 404 ? ", so the server is running but has no such page" : "";
  const why = exists === false ? "Its name doesn't exist in DNS" : FAILED[seen.status] && failed ? FAILED[seen.status] : seen.status === 0 ? (seen.error === "timeout" ? "It gave no answer in time, twice" : "The connection failed, twice") : `It answers with an error, ${statusText(seen.status)}`;
  const facts = up ? `It answered ${statusText(http)} in ${ms} ms at ${clock(now)}${guarded}.` : `${why}, at ${clock(now)}.${outside ? ` ${outside.length} probes in other places got no good answer either.` : ""}`;
  const link = deep ? connection(addresses, timed) : null;
  const history = PAST.test(question) && !/\bright now|currently\b/i.test(question) ? " This is one live check, not a record of past uptime." : "";
  return {
    up, status, target: where, http_status: http, response_ms: ms, uptime_pct: null, dns_resolves: exists, final_url: seen.moved ? seen.final.split("?")[0] : null,
    status_page: report?.says ?? null, incidents: report?.incidents.map(({ title }) => title) ?? null, ...link?.fields, checked_at: new Date(now).toISOString(),
    answer: `${opening(question || target, up)}${where} is ${up ? "up" : "down"}. ${facts}${link?.line ?? ""}${pageLine(report)}${history}`,
  };
}
