// Deploy every miner but the two that Cloudflare builds, one at a time. Those two go only when named.
// A miner that doesn't answer afterwards goes back to its previous version.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";

// Cloudflare deploys these itself on each push, so this script leaves them alone unless asked by name.
export const CONNECTED = ["cve", "domain"];

export function choose(names, asked = []) {
  const refused = asked.filter((name) => !names.includes(name));
  if (refused.length > 0) throw new Error(`not deployable from here: ${refused.join(", ")}`);
  return names.filter((name) => (asked.length === 0 ? !CONNECTED.includes(name) : asked.includes(name)));
}

const root = new URL("../", import.meta.url);
const wrangler = (...args) => execFileSync("npx", ["--no-install", "wrangler", ...args], { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
const addressOf = (name) => readFileSync(new URL(`miners/${name}/registration.yaml`, root), "utf8").match(/^base_url: (\S+)$/m)[1];

export async function answers(address, { tries = 10, pause = 3000 } = {}) {
  for (let i = 0; i < tries; i += 1) {
    const body = await fetch(`${address}/health`, { signal: AbortSignal.timeout(10_000) }).then((response) => (response.ok ? response.json() : null)).catch(() => null);
    if (body?.status === "ok") return true;
    await new Promise((resolve) => setTimeout(resolve, pause));
  }
  return false;
}

async function main() {
  const failed = [];
  for (const name of choose(readdirSync(new URL("miners/", root)), process.argv.slice(2))) {
    const config = `miners/${name}/wrangler.jsonc`;
    if (/"workers_dev": false/.test(readFileSync(new URL(config, root), "utf8"))) {
      wrangler("deploy", "-c", config);
      console.log(`${name} is switched off`);
      continue;
    }
    const before = await answers(addressOf(name), { tries: 1 });
    try {
      wrangler("deploy", "-c", config);
      if (await answers(addressOf(name))) continue;
      if (before) wrangler("rollback", "-c", config, "--message", "Health check failed", "--yes");
    } catch {
      // wrangler has already printed the reason.
    }
    failed.push(name);
  }
  console.log(failed.length ? `failed: ${failed.join(", ")}` : "all deployed and answering");
  process.exitCode = failed.length ? 1 : 0;
}

if (import.meta.main ?? process.argv[1] === new URL(import.meta.url).pathname) await main();
