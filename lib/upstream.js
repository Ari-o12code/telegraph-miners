import { PublicError, unavailable } from "./errors.js";

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_BYTES = 2_000_000;
const RETRY_WITHIN_MS = 2000;
const RETRY_PAUSE_MS = 300;

// Read up to maxBytes. A longer body is an error, unless only its head is wanted.
async function readCapped(response, maxBytes, head) {
  const declared = Number(response.headers.get("content-length"));
  if (declared > maxBytes && !head) throw new Error("response too large");
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes && !head) {
      await reader.cancel();
      throw new Error("response too large");
    }
    chunks.push(value);
    if (size >= maxBytes && head) {
      await reader.cancel();
      break;
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

// Send a read again, once, when the source drops it or answers 5xx straight away.
async function send(target, init, timeoutMs) {
  const started = Date.now();
  const once = () => fetch(target, { ...init, signal: AbortSignal.timeout(timeoutMs - (Date.now() - started)) });
  const again = () => init.method === "GET" && Date.now() - started < Math.min(RETRY_WITHIN_MS, timeoutMs / 2);
  const pause = () => new Promise((resolve) => setTimeout(resolve, RETRY_PAUSE_MS * waiting.scale));
  let response;
  try {
    response = await once();
  } catch (error) {
    if (!again()) throw error;
    await pause();
    return once();
  }
  if (response.status < 500 || !again()) return response;
  await response.body?.cancel();
  await pause();
  return once();
}

// Fetch from a fixed list of hosts. Redirects are refused unless a source is
// allowed a move within its own host, as GitHub does for renamed repositories.
// Statuses in "missing" mean the source has no such item.
export async function fetchBytes(url, options) {
  const { hosts, headers = {}, method = "GET", body, timeoutMs = DEFAULT_TIMEOUT_MS, maxBytes = DEFAULT_MAX_BYTES, name, moves = 0, cf, missing = [404], head = false, partial = false } = options;
  const target = new URL(url);
  if (target.protocol !== "https:" || !hosts.includes(target.hostname) || target.port !== "") {
    throw new Error("upstream host is not on the allow list");
  }
  try {
    const init = { method, body, headers: { "user-agent": "telegraph-miners/0.1", ...headers }, redirect: "manual", ...(cf ? { cf } : {}) };
    const response = await send(target, init, timeoutMs);
    if (moves > 0 && [301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const next = new URL(response.headers.get("location"), target);
      if (next.hostname === target.hostname) return await fetchBytes(next, { ...options, moves: moves - 1 });
    }
    if (missing.includes(response.status)) {
      await response.body?.cancel();
      return { status: 404, bytes: new Uint8Array() };
    }
    if (response.status !== 200 && !(partial && response.status === 206)) {
      await response.body?.cancel();
      throw new Error(`status ${response.status}`);
    }
    return { status: 200, bytes: await readCapped(response, maxBytes, head) };
  } catch (error) {
    if (/^status (?:403|429)$/.test(error.message)) throw unavailable(`${name} is limiting calls right now. Try again shortly.`);
    if (error instanceof PublicError) throw error;
    throw unavailable(`${name} did not answer. Try again shortly.`);
  }
}

export async function fetchText(url, options) {
  const { status, bytes } = await fetchBytes(url, options);
  return { status, text: new TextDecoder().decode(bytes) };
}

export async function fetchJson(url, options) {
  const { status, text } = await fetchText(url, options);
  if (status === 404) return { status, data: null };
  try {
    return { status, data: JSON.parse(text) };
  } catch {
    throw unavailable(`${options.name} sent an unreadable answer. Try again shortly.`);
  }
}

// Keep good answers at Cloudflare's edge for this many seconds, and never keep an error.
export const edgeCache = (seconds) => ({ cacheEverything: true, cacheTtlByStatus: { "200-299": seconds, "300-599": -1 } });

// Free sources count calls by address, and Cloudflare's addresses are shared. When one
// is busy, wait and ask again. Telegraph allows 90 seconds for an answer.
// Tests shorten the pauses.
export const waiting = { scale: 1 };
export async function whenFree(ask, pauses = [1000, 3000, 6000]) {
  for (const pause of pauses) {
    try {
      return await ask();
    } catch (error) {
      if (!(error instanceof PublicError) || error.status !== 503) throw error;
      await new Promise((resolve) => setTimeout(resolve, pause * waiting.scale));
    }
  }
  return ask();
}
