// Ask the miners real questions. By default they run here against their live sources.
// With --deployed the questions go to the addresses in the registration files.
import { readFileSync } from "node:fs";
import { CASES, DEPLOYED_ONLY } from "./cases.js";
import { FRESH, SPREAD } from "./spread.js";

const args = process.argv.slice(2);
const deployed = args.includes("--deployed");
const only = args.filter((arg) => !arg.startsWith("--"));
// --skip=11 --take=3 asks only a part of each miner's list.
const number = (name, other) => Number(args.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1] ?? other);
const [skip, take] = [number("skip", 0), number("take", Infinity)];
const limits = { limit: async () => ({ success: true }) };
// The sanctions miner reads files that scripts/lists.js makes.
const LISTS = { fetch: async ({ url }) => new Response(readFileSync(new URL(`../miners/sanctions/lists${new URL(url).pathname}`, import.meta.url))) };
// scripts/places.js makes the IP location tables.
const PLACES = { fetch: async ({ url }) => { try { return new Response(readFileSync(new URL(`../miners/addresses/places${new URL(url).pathname}`, import.meta.url))); } catch { return new Response("", { status: 404 }); } } };
const env = { CALLER_LIMIT: limits, TOTAL_LIMIT: limits, GITHUB_TOKEN: process.env.GITHUB_TOKEN, LISTS, PLACES };

const address = (miner) => readFileSync(new URL(`../miners/${miner}/registration.yaml`, import.meta.url), "utf8").match(/^base_url: (\S+)$/m)[1];
async function ask(miner, path, params) {
  const query = `${path}?${new URLSearchParams(params)}`;
  if (deployed) return fetch(`${address(miner)}${query}`, { signal: AbortSignal.timeout(90_000) });
  const { default: service } = await import(`../miners/${miner}/index.js`);
  return service.fetch(new Request(`https://miner.test${query}`), env);
}

const results = {};
let bad = 0;
// A refusal can come back as 200 with its code in the body.
const REFUSED = { 400: "bad_input", 404: "not_found", 422: "not_covered" };
async function tryOne([miner, path, params, field, passes]) {
  const started = Date.now();
  let status = 0;
  let body = {};
  try {
    const response = await ask(miner, path, params);
    status = response.status;
    body = await response.json();
  } catch (error) {
    body = { error: error.name };
  }
  const took = Date.now() - started;
  const good = typeof field === "number" ? status === field || (status === 200 && body.code === REFUSED[field]) : status === 200 && passes(body[field]);
  if (!good) bad += 1;
  const row = (results[miner] ??= { asked: 0, right: 0, times: [] });
  row.asked += 1;
  row.right += good ? 1 : 0;
  row.times.push(took);
  console.log(`${good ? "ok  " : "FAIL"} ${miner} ${JSON.stringify(params)} ${status} ${took} ms ${typeof field === "number" ? "" : `${field}=${body[field]}`} | ${body.answer ?? body.error}`);
}

// One question at a time to each miner, and all the miners side by side.
const bank = args.includes("--fresh") ? FRESH : args.includes("--wide") ? SPREAD : CASES;
const asked = bank.filter(([miner]) => (only.length === 0 || only.includes(miner)) && (deployed || !DEPLOYED_ONLY.includes(miner)));
await Promise.all([...new Set(asked.map(([miner]) => miner))].map(async (miner) => {
  const rows = asked.filter(([name]) => name === miner).slice(skip, skip + take);
  // --some asks six questions spread over the list, to spare the language model.
  const step = args.includes("--some") ? Math.max(1, rows.length / 6) : 1;
  for (let at = 0; at < rows.length; at += step) await tryOne(rows[Math.floor(at)]);
}));
for (const [miner, { asked, right, times }] of Object.entries(results)) {
  const sorted = times.sort((a, b) => a - b);
  console.log(`${miner}: ${right} of ${asked} right, median ${sorted[Math.floor(sorted.length / 2)]} ms, slowest ${sorted.at(-1)} ms`);
}
console.log(bad ? `${bad} failed` : "all passed");
process.exitCode = bad ? 1 : 0;
