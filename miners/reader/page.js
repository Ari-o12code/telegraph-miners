import { badInput, notFound, unavailable } from "../../lib/errors.js";
import { refusal } from "../../lib/probe.js";

const MAX_BYTES = 1_500_000;
const MOVES = [301, 302, 303, 307, 308];
const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: ", ", ndash: "-", hellip: "...", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', copy: "(c)", reg: "(R)", trade: "(TM)", euro: "€", pound: "£", yen: "¥", cent: "¢", deg: "°", times: "x", middot: "·", bull: "·" };
const safe = (code) => (code > 31 && code < 0x110000 ? String.fromCodePoint(code) : " ");
export const unescape = (text) => text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (all, dec, hex, name) => (dec ? safe(Number(dec)) : hex ? safe(parseInt(hex, 16)) : NAMED[name.toLowerCase()] ?? all));

const attribute = (tag, name) => unescape(tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"))?.slice(1).find(Boolean) ?? "").trim();

// A page's title, its own summary fields and its readable text.
export function readHtml(html) {
  const metas = {};
  for (const [tag] of html.matchAll(/<meta\b[^>]{1,2000}>/gi)) {
    const key = (attribute(tag, "property") || attribute(tag, "name") || attribute(tag, "itemprop")).toLowerCase();
    if (/^(?:og:(?:title|description|site_name|type)|description|author|article:(?:published_time|modified_time|author)|date|datepublished|keywords|product:price:(?:amount|currency)|twitter:title)$/.test(key) && !metas[key]) metas[key] = attribute(tag, "content").slice(0, 400);
  }
  const data = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map(([, body]) => body.replace(/\s+/g, " ").trim().slice(0, 2500)).slice(0, 2);
  const title = unescape((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? metas["og:title"] ?? "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 300);
  let body = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(title|script|style|noscript|svg|template|iframe|form|nav|footer)\b[\s\S]*?<\/\1>/gi, " ");
  const main = body.match(/<(main|article)\b[\s\S]*<\/\1>/i)?.[0];
  if (main && main.length > 1200) body = main;
  const text = unescape(body.replace(/<\/?(?:p|div|br|li|ul|ol|tr|table|h[1-6]|section|article|header|blockquote|dt|dd|pre)\b[^>]*>/gi, "\n").replace(/<\/t[dh]>/gi, " | ").replace(/<[^>]+>/g, " ")).split("\n").map((line) => line.replace(/\s+/g, " ").trim()).filter((line) => line && line !== "|").join("\n");
  return { title, metas, data, text };
}

async function readCapped(response) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let [text, size] = ["", 0];
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) return text;
    size += value.byteLength;
    text += decoder.decode(value, { stream: true });
  }
  await reader.cancel().catch(() => {});
  return text;
}

// Fetch one public page. Every move is checked, so a public page can't lead to a private one.
export async function fetchPage(start) {
  let url = start;
  const signal = AbortSignal.timeout(20_000);
  for (let move = 0; move < 6; move += 1) {
    const reason = refusal(url);
    if (reason) throw badInput(reason.replaceAll("checked", "read"));
    let response;
    try {
      response = await fetch(url, { redirect: "manual", signal, headers: { "user-agent": "Mozilla/5.0 (compatible; page-reader/1.0)", accept: "text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5", "accept-language": "en" } });
    } catch {
      throw unavailable(`${url.hostname} did not answer. Try again shortly.`);
    }
    if (MOVES.includes(response.status) && response.headers.get("location")) {
      await response.body?.cancel();
      try { url = new URL(response.headers.get("location"), url); } catch { throw notFound(`${start.hostname} sends the reader to an address that can't be read.`); }
      continue;
    }
    const type = (response.headers.get("content-type") ?? "").toLowerCase();
    if (response.status !== 200) { await response.body?.cancel(); throw notFound(`${url.hostname} answered HTTP ${response.status} for that page, so there is nothing to read.`); }
    if (type && !/text|html|xml|json/.test(type)) { await response.body?.cancel(); throw notFound(`That address holds ${type.split(";")[0]}, not a page of text.`); }
    const body = await readCapped(response);
    return /html|xml/.test(type) || /^\s*<(?:!doctype|html)/i.test(body) ? { url: url.href, ...readHtml(body) } : { url: url.href, title: "", metas: {}, data: [], text: body.replace(/\r/g, "") };
  }
  throw notFound(`${start.hostname} keeps redirecting, so there is no page to read.`);
}
