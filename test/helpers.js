import { mock } from "node:test";
import { deflateRawSync } from "node:zlib";
import { waiting } from "../lib/upstream.js";

waiting.scale = 0.001;

export const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

// Answer upstream calls by host. A missing host fails the call.
export function mockFetch(byHost) {
  const calls = [];
  mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    calls.push(url);
    const answer = byHost[url.hostname];
    if (!answer) throw new TypeError("connection failed");
    return answer(url, init);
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

// A zip as CAISO writes it: the sizes sit only in the central directory.
export function zip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const packed = deflateRawSync(Buffer.from(text));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(name.length, 26);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(8, 10);
    head.writeUInt32LE(packed.length, 20);
    head.writeUInt16LE(name.length, 28);
    head.writeUInt32LE(offset, 42);
    const entry = Buffer.concat([local, Buffer.from(name), packed, Buffer.alloc(16)]);
    parts.push(entry);
    central.push(head, Buffer.from(name));
    offset += entry.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, directory, end]));
}
