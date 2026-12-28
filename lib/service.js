import { PublicError, badInput } from "./errors.js";

const MAX_BODY_BYTES = 4096;
const MAX_QUERY_BYTES = 2048;

const HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "referrer-policy": "no-referrer",
};

const reply = (status, body, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...extra } });

const fail = (status, code, message, extra) => reply(status, { error: message, code }, extra);

async function readBody(request) {
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) throw badInput("Send a JSON body or use query parameters.");
  const reader = request.body?.getReader();
  if (!reader) throw badInput("The request body is empty.");
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new PublicError(413, "too_large", "The request body is over 4 KB.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let body;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw badInput("The request body is not valid JSON.");
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) throw badInput("Send a JSON object.");
  return body;
}

// Keep only declared parameters, as trimmed strings of bounded length.
function pickParams(source, declared) {
  const params = {};
  for (const [name, { max = 256, required = false, multiline = false }] of Object.entries(declared)) {
    const given = source(name);
    const value = typeof given === "number" && Number.isFinite(given) ? String(given) : given;
    if (value === undefined || value === null || value === "") {
      if (required) throw badInput(`Missing parameter: ${name}.`);
      continue;
    }
    if (typeof value !== "string") throw badInput(`${name} must be text.`);
    const text = value.trim();
    if (text === "" && required) throw badInput(`Missing parameter: ${name}.`);
    if (text.length > max) throw badInput(`${name} is longer than ${max} characters.`);
    const control = multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/;
    if (control.test(text)) throw badInput(`${name} has control characters in it.`);
    if (text) params[name] = text;
  }
  return params;
}

async function overLimit(env, request) {
  const caller = request.headers.get("cf-connecting-ip") ?? "unknown";
  if (!env.CALLER_LIMIT || !env.TOTAL_LIMIT) throw new Error("rate limit bindings are missing");
  const mine = await env.CALLER_LIMIT.limit({ key: caller });
  if (!mine.success) return true;
  const all = await env.TOTAL_LIMIT.limit({ key: "all" });
  return !all.success;
}

const ERRORS = { 400: "The request is missing something or can't be read", 404: "The source has no such item", 422: "Out of scope for this service", 429: "Too many requests", 503: "A source is down or sources disagree" };

// Describe the service from its own routes, so the description can't drift from the code.
function describe({ service, sources, notice }, routes, origin) {
  const paths = Object.fromEntries(Object.entries(routes).map(([path, { params }]) => [path, {
    get: {
      parameters: Object.entries(params).map(([name, { required = false, max = 256 }]) => ({ name, in: "query", required, schema: { type: "string", maxLength: max } })),
      responses: {
        200: { description: "The answer as JSON, with a short answer sentence" },
        ...Object.fromEntries(Object.entries(ERRORS).map(([status, description]) => [status, { description: `${description}. JSON with error and code.` }])),
      },
    },
  }]));
  return { openapi: "3.1.0", info: { title: service, version: "1", description: `Sources: ${sources.join(", ")}.${notice ? ` ${notice}` : ""}` }, servers: [{ url: origin }], paths };
}

export function createService({ about, routes }) {
  return {
    async fetch(request, env) {
      try {
        const url = new URL(request.url);
        if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) {
          return reply(200, { status: "ok", ...about, description: "/openapi.json" });
        }
        if (request.method === "GET" && url.pathname === "/openapi.json") return reply(200, describe(about, routes, url.origin));
        const route = routes[url.pathname];
        if (!route) return fail(404, "no_such_path", "No such path.");
        if (request.method !== "GET" && request.method !== "POST") {
          return fail(405, "method_not_allowed", "Use GET or POST.", { allow: "GET, POST" });
        }
        if (await overLimit(env, request)) {
          return fail(429, "rate_limited", "Too many requests. Try again in a minute.", { "retry-after": "60" });
        }
        let source;
        if (request.method === "GET") {
          if (url.search.length > MAX_QUERY_BYTES) throw badInput("The query string is too long.");
          source = (name) => url.searchParams.get(name);
        } else {
          const body = await readBody(request);
          source = (name) => (Object.hasOwn(body, name) ? body[name] : undefined);
        }
        return reply(200, await route.handle(pickParams(source, route.params), env));
      } catch (error) {
        if (error instanceof PublicError) return fail(error.status, error.code, error.message);
        // The type alone: messages can carry what the caller sent.
        console.error("unexpected", error?.name ?? "Error");
        return fail(500, "internal", "Something went wrong here.");
      }
    },
  };
}
