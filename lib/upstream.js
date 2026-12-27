import { PublicError, unavailable } from "./errors.js";

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_BYTES = 2_000_000;

async function readCapped(response, maxBytes) {
  const declared = Number(response.headers.get("content-length"));
  if (declared > maxBytes) throw new Error("response too large");
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error("response too large");
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

// Fetch from a fixed list of hosts. Redirects are refused unless a source is
// allowed a move within its own host, as GitHub does for renamed repositories.
export async function fetchText(url, options) {
  const { hosts, headers = {}, method = "GET", body, timeoutMs = DEFAULT_TIMEOUT_MS, maxBytes = DEFAULT_MAX_BYTES, name, moves = 0, cf } = options;
  const target = new URL(url);
  if (target.protocol !== "https:" || !hosts.includes(target.hostname) || target.port !== "") {
    throw new Error("upstream host is not on the allow list");
  }
  try {
    const response = await fetch(target, {
      method,
      body,
      headers: { "user-agent": "telegraph-miners/0.1", ...headers },
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      ...(cf ? { cf } : {}),
    });
    if (moves > 0 && [301, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const next = new URL(response.headers.get("location"), target);
      if (next.hostname === target.hostname) return await fetchText(next, { ...options, moves: moves - 1 });
    }
    if (response.status === 404) {
      await response.body?.cancel();
      return { status: 404, text: "" };
    }
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new Error(`status ${response.status}`);
    }
    return { status: 200, text: await readCapped(response, maxBytes) };
  } catch (error) {
    if (/^status (?:403|429)$/.test(error.message)) throw unavailable(`${name} is limiting calls right now. Try again shortly.`);
    if (error instanceof PublicError) throw error;
    throw unavailable(`${name} did not answer. Try again shortly.`);
  }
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
