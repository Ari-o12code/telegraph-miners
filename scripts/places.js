// Cut the DB-IP Lite tables (CC BY 4.0, https://db-ip.com) into small files that the IP location miner reads.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { SPAN, file6, fileOf, head6, number } from "../miners/addresses/shards.js";

const FOLDER = new URL("../miners/addresses/places/", import.meta.url);

async function open(kind, now = new Date()) {
  // The new month's file can appear a few days late.
  for (const back of [0, 1]) {
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
    const response = await fetch(`https://download.db-ip.com/free/dbip-${kind}-lite-${month}.csv.gz`, { headers: { "user-agent": "telegraph-miners/0.1" }, signal: AbortSignal.timeout(240_000) });
    if (response.status === 200) return createInterface({ input: Readable.fromWeb(response.body).pipe(createGunzip()), crlfDelay: Infinity });
    await response.body?.cancel();
  }
  throw new Error(`no DB-IP ${kind} file`);
}
const cells = (line) => (line.includes('"') ? [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(([, quoted, bare]) => (quoted !== undefined ? quoted.replaceAll('""', '"') : bare)) : line.split(","));
const tidy = (value) => value.replace(/[|\n\u0000-\u001f<>]+/g, " ").trim().slice(0, 80);

export async function cut() {
  const four = new Map();
  const six = new Map();
  const shard = (file) => four.get(file) ?? four.set(file, { places: new Map(), ranges: [], networks: [], last: -1 }).get(file);
  let rows = 0;
  let last = "";
  for await (const line of await open("city")) {
    const [from, to, , code, region, city, lat, lon] = cells(line);
    rows += 1;
    if (from.includes(":")) {
      if (code === last) continue;
      last = code;
      const head = head6(from);
      const file = file6(head);
      (six.get(file) ?? six.set(file, []).get(file)).push([head, code]);
      continue;
    }
    const place = [code, tidy(region), tidy(city.replace(/\s*\(.*\)$/, "")), lat && Number(lat).toFixed(3), lon && Number(lon).toFixed(3)].join("|");
    for (let start = number(from), end = number(to); start <= end; start = (Math.floor(start / SPAN) + 1) * SPAN) {
      const one = shard(fileOf(start));
      const index = one.places.get(place) ?? one.places.set(place, one.places.size).get(place);
      if (index !== one.last) one.ranges.push(`${start.toString(36)}|${index.toString(36)}`);
      one.last = index;
    }
  }
  for await (const line of await open("asn")) {
    const [from, to, asn, name] = cells(line);
    if (from.includes(":")) continue;
    for (let start = number(from), end = number(to); start <= end; start = (Math.floor(start / SPAN) + 1) * SPAN) shard(fileOf(start)).networks.push(`${start.toString(36)}|${end.toString(36)}|${asn}|${tidy(name)}`);
  }
  // A country that runs on past a file's edge opens the next one.
  let running = "ZZ";
  const heads = [...six].sort((a, b) => a[1][0][0] - b[1][0][0]).map(([file, list]) => { const opened = running; running = list.at(-1)[1]; return [file, list, opened]; });
  return { rows, four, six: heads };
}

if (import.meta.main ?? process.argv[1] === new URL(import.meta.url).pathname) {
  const { rows, four, six } = await cut();
  if (rows < 1_000_000 || four.size < 1500) throw new Error(`only ${rows} rows were read`);
  rmSync(FOLDER, { recursive: true, force: true });
  for (const part of ["4", "6"]) mkdirSync(new URL(`${part}/`, FOLDER), { recursive: true });
  let size = 0;
  for (const [file, { places, ranges, networks }] of four) {
    const text = [[...places.keys()].join("\n"), ranges.join("\n"), networks.join("\n")].join("\n\n");
    size += text.length;
    writeFileSync(new URL(`.${file}`, FOLDER), text);
  }
  for (const [file, list, opened] of six) writeFileSync(new URL(`.${file}`, FOLDER), [`0|${opened}`, ...list.map(([head, code]) => `${head.toString(36)}|${code}`)].join("\n"));
  console.log(`${rows} rows in ${four.size + six.length} files, ${(size / 1e6).toFixed(0)} MB`);
}
