// Cut two open card issuer lists, both CC BY 4.0, into small files for the payment number miner.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";

const FIRST = "https://raw.githubusercontent.com/iannuttall/binlist-data/master/binlist-data.csv";
const SECOND = "https://raw.githubusercontent.com/venelinkochev/bin-list-data/master/bin-list-data.csv";
const folder = new URL("../miners/payments/bins/", import.meta.url);
const read = async (url) => { const response = await fetch(url, { headers: { "user-agent": "telegraph-miners/0.1" }, signal: AbortSignal.timeout(120_000) }); if (!response.ok) throw new Error(`${url} answered ${response.status}`); return response.text(); };
const cells = (line) => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(([, quoted, bare]) => (quoted ?? bare).replaceAll('""', '"').replace(/[|\u0000-\u001f<>]+/g, " ").trim());
const words = (name) => name.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((word) => word.length > 2 && !/^(?:bank|the|and|plc|ltd|inc|national|association|company|card|cards|services|of)$/.test(word));

export function merge(first, second) {
  const rows = new Map();
  for (const line of second.split("\n").slice(1)) { const [bin, brand, type, level, issuer, , , country] = cells(line); if (/^\d{6,8}$/.test(bin ?? "")) rows.set(bin, [brand, type, level, issuer, country, ""]); }
  for (const line of first.split("\n").slice(1)) {
    const [bin, brand, type, level, issuer, country] = cells(line);
    if (!/^\d{6,8}$/.test(bin ?? "")) continue;
    const had = rows.get(bin);
    if (!issuer) { if (!had) rows.set(bin, [brand, type, level, "", country, ""]); continue; }
    const other = had?.[3] && !words(issuer).some((word) => words(had[3]).some((one) => one.startsWith(word) || word.startsWith(one))) ? had[3] : "";
    rows.set(bin, [brand, type, level || (had?.[2] ?? ""), issuer, country || (had?.[4] ?? ""), other]);
  }
  const files = new Map();
  for (const [bin, row] of [...rows].sort(([a], [b]) => (a < b ? -1 : 1))) { const key = bin.slice(0, 3); files.set(key, `${files.get(key) ?? ""}${[bin, ...row.map((cell) => cell.slice(0, 60))].join("|")}\n`); }
  return { files, count: rows.size };
}

if (process.argv[1]?.endsWith("bins.js")) {
  const { files, count } = merge(await read(FIRST), await read(SECOND));
  if (count < 300_000) throw new Error(`the issuer lists look cut off: ${count} rows`);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  for (const [key, text] of files) writeFileSync(new URL(`${key}.txt`, folder), text);
  console.log(`${count} prefixes in ${files.size} files, the largest ${Math.max(...[...files.values()].map((text) => text.length))} bytes`);
}
