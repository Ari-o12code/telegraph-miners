import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, mock, test } from "node:test";
import { current, fileName, published, serves, sha256 } from "../scripts/files.js";
import { mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());

test("a published registration file never changes, and every miner's current one is there", () => {
  const files = published();
  for (const { name, hash } of files) assert.equal(name.match(/-([0-9a-f]{12})\.yaml$/)?.[1], hash.slice(0, 12), name);
  const names = files.map(({ name }) => name);
  for (const miner of readdirSync(new URL("../miners/", import.meta.url))) assert.ok(names.includes(fileName(miner, current(miner))), miner);
});

test("the files stay public and nothing else is served with them", () => {
  const folder = new URL("../registrations/public/", import.meta.url);
  assert.deepEqual(readdirSync(folder).filter((name) => !name.endsWith(".yaml")), ["_headers"]);
  assert.match(readFileSync(new URL("../registrations/wrangler.jsonc", import.meta.url), "utf8"), /"name": "miner-files"/);
});

test("the served bytes must match the hash", async () => {
  mockFetch({ "good.test": () => new Response("a: 1\n"), "bad.test": () => new Response("a: 2\n") });
  const hash = sha256(Buffer.from("a: 1\n"));
  assert.equal(await serves({ url: "https://good.test/x", hash }, { tries: 1, pause: 1 }), true);
  assert.equal(await serves({ url: "https://bad.test/x", hash }, { tries: 2, pause: 1 }), false);
});
