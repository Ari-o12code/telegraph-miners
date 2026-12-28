import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import * as yaml from "js-yaml";
import { check } from "../scripts/check-registrations.js";

const root = new URL("../miners/", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

test("every registration file matches the schema and the code", () => {
  const names = readdirSync(root);
  assert.ok(names.length >= 5);
  const slugs = new Set();
  const tasks = [];
  for (const name of names) {
    const config = yaml.load(read(`${name}/registration.yaml`));
    assert.deepEqual(check(config, read(`${name}/index.js`)), [], name);
    slugs.add(config.slug);
    tasks.push(...config.semantics.supported_intents);
  }
  assert.equal(slugs.size, names.length);
  assert.equal(new Set(tasks).size, tasks.length, "two miners serve the same task");
});

test("the checker catches a wrong key, route, task and unset address", () => {
  const config = yaml.load(read("cve/registration.yaml"));
  const source = read("cve/index.js");
  assert.equal(check({ ...config, extra: 1 }, source).length, 1);
  assert.equal(check(config, source.replace("/v1/cvss\": {", "/v1/other\": {")).length, 1);
  assert.equal(check({ ...config, semantics: { supported_intents: [] } }, source).length, 1);
  assert.equal(check({ ...config, base_url: "https://miner-cve.REPLACE-ME.workers.dev" }, source, { ready: true }).length, 1);
  assert.deepEqual(check(config, source, { ready: true }), []);
  for (const key of ["input_schema", "output_schema", "intent_mapping"]) assert.ok(check({ ...config, [key]: undefined }, source).some((problem) => problem.includes(key)), key);
});
