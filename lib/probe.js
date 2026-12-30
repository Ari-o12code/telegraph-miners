import { isIpv4 } from "../miners/domain/names.js";

// Ask a public web address how it is doing. Only its status, timing and type come back, never its content.
const MOVES = [301, 302, 303, 307, 308];
const REFUSED = /(?:^|\.)(?:localhost|local|internal|lan|home|corp|test|invalid|onion|arpa|plain-checks\.workers\.dev)$/i;
const MAX_READ = 65_536;
export const patience = { timeout: 12_000, pause: 1500 };

const LINK = /https?:\/\/[^\s"'<>`|\\^{}]+/i;
const HOST = /(?<![@\w.-])((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})(:\d{2,5})?(\/[^\s"'<>`|\\^{}]*)?/gi;
const NOT_A_HOST = /\.(?:js|py|json|html?|php|txt|csv|yaml|yml|md|ts|go|rs|sh|png|jpe?g|pdf|xml|log)$/i;
const trim = (text) => text.replace(/[.,;:!?)\]]+$/, "");

// The first web address in a text, as a URL, or null.
export function findTarget(text) {
  const link = text.match(LINK)?.[0];
  if (link) {
    try {
      return new URL(trim(link));
    } catch {
      return null;
    }
  }
  for (const [, host, port = "", path = ""] of text.matchAll(HOST)) {
    if (NOT_A_HOST.test(host) && !path) continue;
    try {
      return new URL(`https://${host}${port}${trim(path)}`);
    } catch {
      continue;
    }
  }
  return null;
}

// The words of a question without its addresses, so that a name like down.example.com isn't read as a word.
export const wordsOnly = (text) => text.replace(new RegExp(LINK, "gi"), "it").replace(HOST, "it");

// Why an address can't be asked, or null when it can.
export function refusal(url) {
  const host = url.hostname.replace(/\.$/, "");
  if (!/^https?:$/.test(url.protocol)) return "Only http and https addresses can be checked.";
  if (url.username || url.password) return "Send the address without a user name or password in it.";
  if (url.port && !["80", "443", "8080", "8443"].includes(url.port)) return "Only the web ports 80, 443, 8080 and 8443 can be checked.";
  if (isIpv4(host) || host.startsWith("[") || !host.includes(".") || REFUSED.test(host)) return "Send a public host name. Bare IP addresses and private names can't be checked from here.";
  return null;
}

async function readHead(response) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let [text, size] = ["", 0];
  while (size < MAX_READ) {
    const { done, value } = await reader.read();
    if (done) return text;
    size += value.byteLength;
    text += decoder.decode(value, { stream: true });
  }
  await reader.cancel().catch(() => {});
  return text;
}

async function once(start, accept) {
  let url = start;
  const began = Date.now();
  const signal = AbortSignal.timeout(patience.timeout);
  for (let move = 0; move < 6; move += 1) {
    const response = await fetch(url, { redirect: "manual", signal, headers: { "user-agent": "Mozilla/5.0 (compatible; uptime-check/1.0)", accept } });
    const ms = Date.now() - began;
    const next = MOVES.includes(response.status) ? response.headers.get("location") : null;
    if (!next) {
      const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase().slice(0, 60);
      const text = await readHead(response).catch(() => "");
      let json = false;
      if (/json/.test(type) || /^\s*[[{]/.test(text)) {
        try {
          JSON.parse(text);
          json = true;
        } catch {
          json = text.length >= MAX_READ / 2;
        }
      }
      return { status: response.status, ms, type, json, text, final: url.href, moved: url.hostname !== start.hostname };
    }
    await response.body?.cancel();
    url = new URL(next, url);
    if (refusal(url)) return { status: response.status, ms, type: "", json: false, text: "", final: start.href, moved: false };
  }
  return { status: 310, ms: Date.now() - began, type: "", json: false, text: "", final: url.href, moved: true };
}

const failed = ({ status }) => status === 0 || status >= 500;

// Ask twice before calling an address down, so one lost packet doesn't decide it.
export async function probe(url, accept = "*/*") {
  const attempt = () => once(url, accept).catch((error) => ({ status: 0, badCertificate: /CERT|SELF_SIGNED|UNABLE_TO_|ERR_TLS/.test(error?.cause?.code ?? ""), ms: null, type: "", json: false, text: "", final: url.href, moved: false, error: error?.name === "TimeoutError" ? "timeout" : "unreachable" }));
  const first = await attempt();
  if (!failed(first)) return first;
  await new Promise((resolve) => setTimeout(resolve, patience.pause));
  const second = await attempt();
  return failed(second) && first.status !== 0 && second.status === 0 ? first : second;
}

// Whether the name exists in DNS: true, false, or null when that can't be read. The addresses found go into the list given.
export async function resolves(host, found = []) {
  const ask = async (type) => {
    const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(5000) });
    const { Status, Answer = [] } = await response.json();
    found.push(...Answer.filter(({ type: kind }) => kind === 1 || kind === 28).map(({ data }) => String(data)).filter((data) => /^[0-9a-f.:]{3,45}$/i.test(data)));
    return Status === 0 ? Answer.some(({ type: kind }) => kind === 1 || kind === 28) : Status === 3 ? false : null;
  };
  const [a, aaaa] = await Promise.all([ask("A"), ask("AAAA")].map((step) => step.catch(() => null)));
  return a || aaaa ? true : a === null || aaaa === null ? null : false;
}

const WORDS = { 200: "OK", 201: "Created", 204: "No Content", 301: "Moved", 302: "Found", 304: "Not Modified", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed", 406: "Not Acceptable", 410: "Gone", 415: "Unsupported Media Type", 422: "Unprocessable", 429: "Too Many Requests", 451: "Unavailable for Legal Reasons", 500: "Internal Server Error", 502: "Bad Gateway", 503: "Service Unavailable", 504: "Gateway Timeout", 520: "Unknown Error", 521: "Web Server Is Down", 522: "Connection Timed Out", 523: "Origin Is Unreachable", 525: "TLS Handshake Failed", 526: "Invalid Certificate", 530: "Origin DNS Error" };
export const statusText = (status) => (WORDS[status] ? `HTTP ${status} ${WORDS[status]}` : `HTTP ${status}`);
