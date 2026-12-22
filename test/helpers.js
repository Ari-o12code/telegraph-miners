import { mock } from "node:test";

export const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

// Answer upstream calls by host. A missing host fails the call.
export function mockFetch(byHost) {
  const calls = [];
  mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(input);
    calls.push(url);
    const answer = byHost[url.hostname];
    if (!answer) throw new TypeError("connection failed");
    return answer(url);
  });
  return calls;
}

export const openLimits = {
  CALLER_LIMIT: { limit: async () => ({ success: true }) },
  TOTAL_LIMIT: { limit: async () => ({ success: true }) },
};
export const get = (path) => new Request(`https://miner.test${path}`, { headers: { "cf-connecting-ip": "203.0.113.9" } });
export async function call(service, request, env = openLimits) {
  const response = await service.fetch(request, env);
  return { status: response.status, headers: response.headers, body: await response.json() };
}
