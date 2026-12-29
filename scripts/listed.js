// Refresh lib/listed.js, the table that turns a project, chain and symbol into a DefiLlama pool id.
import { writeFileSync } from "node:fs";

const MIN_TVL_USD = 400_000;
const response = await fetch("https://yields.llama.fi/pools");
if (!response.ok) throw new Error(`DefiLlama answered ${response.status}`);
const { data } = await response.json();
const plain = (text) => String(text ?? "").replaceAll("₮", "T").replace(/[^\x20-\x7e]|[`\\]|\$\{/g, "").replaceAll("|", "/").replace(/\s+/g, " ").trim();
const rows = data.filter(({ tvlUsd }) => tvlUsd >= MIN_TVL_USD).sort((a, b) => b.tvlUsd - a.tvlUsd)
  .map(({ pool, project, chain, symbol, poolMeta, exposure }) => [pool, plain(project), plain(chain), plain(symbol), plain(poolMeta), exposure === "multi" ? "m" : ""].join("|"));
const day = new Date().toISOString().slice(0, 10);
writeFileSync(new URL("../lib/listed.js", import.meta.url), `// DefiLlama's pools of $${MIN_TVL_USD.toLocaleString("en-US")} or more on ${day}, deepest first: id, project, chain, symbol, note, and m for more than one token.
// Made by scripts/listed.js.
export const LISTED = \`${rows.join("\n")}\`;
`);
console.log(`${rows.length} pools`);
