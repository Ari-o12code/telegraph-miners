import { asksWhy, reasoned, reviewed, wantsReasoning } from "./explain.js";
import { PublicError, badInput, unavailable } from "./errors.js";

const MAX_BODY_BYTES = 16_384;
const MAX_QUERY_BYTES = 16_384;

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
      throw new PublicError(413, "too_large", "The request body is over 16 KB.");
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

// A caller's whole question, for miners that can also read it when the main input isn't enough.
const QUESTION = { max: 6000, multiline: true };

// Some refusals are answers: no such item, or outside what this miner covers. Telegraph
// counts every error status as silence, so these go out as 200 and say so in the body.
const TOLD = { bad_input: false, not_found: true, not_covered: false };
const told = ({ code, message }) => ({ answer: message, verified: TOLD[code], found: false, in_scope: code !== "not_covered", code });

// Readers may keep only the start of a long body, so lead with the sentence.
const answerFirst = ({ whole, ...body }) => (typeof body.answer === "string" ? { answer: body.answer, ...body } : body);

// Ask with the declared input, then with the whole question. The first refusal is the one to tell.
async function answerWith(route, params, env) {
  try {
    return await route.handle(params, env);
  } catch (error) {
    const main = route.reads;
    if (!main || !params.question || params.question === params[main] || !(error instanceof PublicError) || !Object.hasOwn(TOLD, error.code)) throw error;
    return route.handle({ ...params, [main]: params.question }, env).catch((later) => { throw later instanceof PublicError && later.status !== 503 ? error : later; });
  }
}

// The kind of call and how it went. Never the values, which are the caller's.
function note(env, path, params, kinds, status, code) {
  if (env.NOTE_CALLS !== "yes") return;
  const text = Object.values(params ?? {}).join(" ");
  console.log(JSON.stringify({
    path, status, code, given: Object.fromEntries(Object.entries(params ?? {}).map(([name, value]) => [name, value.length])),
    kinds: Object.entries(kinds ?? {}).filter(([, pattern]) => pattern.test(text)).map(([kind]) => kind),
  }));
}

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

// The looked-up answer, led by a reasoned one when the question asks how, why or what the difference is.
async function explainedWith(field, route, params, env) {
  const question = params.question || params[route.reads];
  if (!field || !env.AI || !wantsReasoning(question)) return answerWith(route, params, env);
  let failed;
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), 30_000); });
  const found = await Promise.race([answerWith(route, params, env), late]).catch((error) => { failed = error; return null; }).finally(() => clearTimeout(timer));
  // A lookup can say that it has answered both parts of a question.
  if (found?.whole && !asksWhy(question)) return found;
  const said = await reasoned(env.AI, field, question, found ? JSON.stringify(found) : "");
  if (!said) {
    if (found) return found;
    throw failed ?? unavailable("The source did not answer in time. Try again shortly.");
  }
  return found ? { ...found, answer: `${said.answer} ${found.answer}` } : { ...said, found: true };
}

// A full question gets a second look, since code can miss how it was put.
async function reviewedWith(reviews, explains, route, params, env) {
  const question = [params.question, params[route.reads]].filter((part, i, all) => part && !all[0]?.includes(i ? part : "\u0000")).join("\n");
  if (!reviews || !env.AI || question.trim().split(/\s+/).length < 5) return explainedWith(explains, route, params, env);
  let failed;
  const found = await explainedWith(explains, route, params, env).catch((error) => { if (!(error instanceof PublicError)) throw error; failed = error; return null; });
  if (found?.judged_by) return found;
  const said = await reviewed(env.AI, reviews, question, found ? JSON.stringify(found) : `Nothing was found: ${failed.message}`);
  if (said) return { ...found, ...said };
  if (failed) throw failed;
  return found;
}

export function createService({ about, routes, tellsRefusals = false, kinds, explains, reviews }) {
  const declared = (route) => (route.reads ? { question: QUESTION, ...route.params } : route.params);
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      let params;
      try {
        if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) {
          return reply(200, { status: "ok", ...about, description: "/openapi.json" });
        }
        if (request.method === "GET" && url.pathname === "/openapi.json") return reply(200, describe(about, Object.fromEntries(Object.entries(routes).map(([path, route]) => [path, { params: declared(route) }])), url.origin));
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
        const given = source;
        if (route.reads) source = (name) => given(name) || (name === route.reads ? given("question") : undefined);
        params = pickParams(source, declared(route));
        const body = await reviewedWith(reviews, explains, route, params, env);
        note(env, url.pathname, params, kinds, 200, "answered");
        return reply(200, answerFirst(body));
      } catch (error) {
        if (error instanceof PublicError) {
          const status = tellsRefusals && params && Object.hasOwn(TOLD, error.code) ? 200 : error.status;
          note(env, url.pathname, params, kinds, status, error.code);
          return status === 200 ? reply(200, told(error)) : fail(status, error.code, error.message);
        }
        // The type alone: messages can carry what the caller sent.
        console.error("unexpected", error?.name ?? "Error");
        return fail(500, "internal", "Something went wrong here.");
      }
    },
  };
}
