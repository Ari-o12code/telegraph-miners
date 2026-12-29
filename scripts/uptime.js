// Ask each deployed miner the first question it should answer, and print a table.
import { readFileSync } from "node:fs";
import { CASES } from "./cases.js";

const firsts = new Map();
for (const [miner, path, params, field] of CASES) if (!firsts.has(miner) && typeof field === "string") firsts.set(miner, [path, params, field]);

// These use a daily allowance of a language model, so only their front page is asked.
for (const miner of ["review", "changes"]) firsts.set(miner, ["/", {}, "service"]);

console.log(`\n${new Date().toISOString().slice(0, 16)}Z\n\n| Miner | Status | Time | Answered |\n| --- | --- | --- | --- |`);
for (const [miner, [path, params, field]] of firsts) {
  const base = readFileSync(new URL(`../miners/${miner}/registration.yaml`, import.meta.url), "utf8").match(/^base_url: (\S+)$/m)[1];
  const started = Date.now();
  const { status, body } = await fetch(`${base}${path}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(30_000) })
    .then(async (response) => ({ status: response.status, body: await response.json().catch(() => ({})) }))
    .catch(() => ({ status: "none", body: {} }));
  console.log(`| ${miner} | ${status} | ${Date.now() - started} ms | ${status === 200 && body[field] !== undefined ? "yes" : "no"} |`);
}
