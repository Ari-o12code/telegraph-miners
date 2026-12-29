import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, mock, test } from "node:test";
import { CONNECTED, answers, choose } from "../scripts/deploy.js";
import { json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const root = new URL("../", import.meta.url);
const names = readdirSync(new URL("miners/", root));

test("deploys a miner that Cloudflare builds only when it is named", () => {
  assert.ok(CONNECTED.every((name) => names.includes(name)));
  assert.deepEqual(choose(names).filter((name) => CONNECTED.includes(name)), []);
  assert.equal(choose(names).length, names.length - CONNECTED.length);
  assert.deepEqual(choose(names, ["vat"]), ["vat"]);
  assert.deepEqual(choose(names, ["domain", "vat"]), ["domain", "vat"]);
  for (const name of ["nope", "../cve"]) assert.throws(() => choose(names, [name]));
});

test("every miner has its own Worker name, address and limits", () => {
  const seen = names.map((name) => {
    const config = readFileSync(new URL(`miners/${name}/wrangler.jsonc`, root), "utf8");
    assert.ok(config.includes(`"name": "miner-${name}"`), name);
    assert.ok(readFileSync(new URL(`miners/${name}/registration.yaml`, root), "utf8").includes(`https://miner-${name}.`), name);
    return [...config.matchAll(/"namespace_id": "(\d+)"/g)].map(([, id]) => id);
  }).flat();
  assert.equal(new Set(seen).size, names.length * 2);
});

test("deploys from main only, with pinned actions, and never on a pull request", () => {
  const workflow = readFileSync(new URL(".github/workflows/deploy.yml", root), "utf8");
  assert.doesNotMatch(workflow, /pull_request/);
  assert.match(workflow, /if: github\.ref == 'refs\/heads\/main'/);
  for (const file of readdirSync(new URL(".github/workflows/", root))) {
    for (const [, action] of readFileSync(new URL(`.github/workflows/${file}`, root), "utf8").matchAll(/uses: (\S+)/g)) assert.match(action, /@[0-9a-f]{40}$/, file);
  }
});

test("reads the health check", async () => {
  mockFetch({ "good.test": () => json({ status: "ok" }), "bad.test": () => json({ error: "x" }, 500) });
  assert.equal(await answers("https://good.test", { tries: 1, pause: 1 }), true);
  assert.equal(await answers("https://bad.test", { tries: 2, pause: 1 }), false);
});
