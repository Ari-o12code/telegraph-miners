// Host each miner's registration file at a fixed public address.
// The name carries the file's hash, so a changed file gets a new address.
//   node scripts/files.js --write    copy the current files
//   node scripts/files.js            deploy them and check the served bytes
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

const HOST = "https://miner-files.plain-checks.workers.dev";
const root = new URL("../", import.meta.url);
const folder = new URL("registrations/public/", root);

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const fileName = (miner, bytes) => `${miner}-${sha256(bytes).slice(0, 12)}.yaml`;
export const current = (miner) => readFileSync(new URL(`miners/${miner}/registration.yaml`, root));
export const published = () => readdirSync(folder).filter((name) => name.endsWith(".yaml")).map((name) => ({ name, url: `${HOST}/${name}`, hash: sha256(readFileSync(new URL(name, folder))) }));

// A new file asked for too early leaves a 404 in the edge cache, so ask under throwaway names until it is there.
export async function serves({ url, hash }, { tries = 10, pause = 3000 } = {}) {
  for (let i = 0; i < tries; i += 1) {
    const bytes = await fetch(`${url}?at=${Date.now()}`, { redirect: "error", signal: AbortSignal.timeout(10_000) }).then((response) => (response.ok ? response.arrayBuffer() : null)).catch(() => null);
    if (bytes && sha256(Buffer.from(bytes)) === hash) return true;
    await new Promise((resolve) => setTimeout(resolve, pause));
  }
  return false;
}

async function main() {
  if (process.argv.includes("--write")) {
    for (const miner of readdirSync(new URL("miners/", root))) {
      const bytes = current(miner);
      writeFileSync(new URL(fileName(miner, bytes), folder), bytes);
    }
    return;
  }
  execFileSync("npx", ["--no-install", "wrangler", "deploy", "-c", "registrations/wrangler.jsonc"], { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
  for (const file of published()) {
    const ok = await serves(file);
    console.log(`${ok ? "ok  " : "FAIL"} ${file.url} 0x${file.hash}`);
    if (!ok) process.exitCode = 1;
  }
}

if (import.meta.main ?? process.argv[1] === new URL(import.meta.url).pathname) await main();
