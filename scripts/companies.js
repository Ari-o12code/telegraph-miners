// Rebuild miners/filings/companies.js from the SEC's list of tickers, which is sorted by size.
import { readFileSync, writeFileSync } from "node:fs";
import { core } from "../miners/filings/sources.js";

const FILE = new URL("../miners/filings/companies.js", import.meta.url);
const clean = (text) => text.replace(/[\\`$|\n]/g, " ").trim();
let rows;
if (process.argv.includes("--names")) rows = readFileSync(FILE, "utf8").split("`")[1].split("\n").map((row) => row.split("|"));
else {
  const listed = Object.values(await (await fetch("https://www.sec.gov/files/company_tickers.json", { headers: { "user-agent": "telegraph-miners/0.1" } })).json());
  rows = [...new Map(listed.toReversed().map((one) => [one.cik_str, [one.cik_str, one.ticker, one.title]])).values()].toReversed().slice(0, 4000);
}
const lines = rows.map(([cik, ticker, name]) => [cik, ticker, clean(name), core(name) === name.toLowerCase() ? "" : core(name)].join("|"));
writeFileSync(FILE, `// The 4,000 largest companies that file with the SEC, biggest first: SEC number, ticker, name, short name. Made by scripts/companies.js.\nexport default \`${lines.join("\n")}\`;\n`);
