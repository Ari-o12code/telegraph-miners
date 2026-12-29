// Fetch the US and UK sanctions lists and cut them into small files for the sanctions miner.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { readOfac, readUk, shards } from "../miners/sanctions/build.js";

const OFAC = "https://www.treasury.gov/ofac/downloads";
const UK = "https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.csv";
const folder = new URL("../miners/sanctions/lists/", import.meta.url);

async function fetchList(url) {
  for (let i = 0; ; i += 1) {
    try {
      const response = await fetch(url, { headers: { "user-agent": "telegraph-miners/0.1" }, signal: AbortSignal.timeout(120_000) });
      if (!response.ok) throw new Error(`${url} answered ${response.status}`);
      return { text: await response.text(), changed: response.headers.get("last-modified") };
    } catch (error) {
      if (i === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}

const [sdn, alt, cons, consAlt, uk] = await Promise.all([`${OFAC}/sdn.csv`, `${OFAC}/alt.csv`, `${OFAC}/consolidated/cons_prim.csv`, `${OFAC}/consolidated/cons_alt.csv`, UK].map(fetchList));
const us = readOfac("S", sdn.text, alt.text);
const other = readOfac("C", cons.text, consAlt.text);
const british = readUk(uk.text);
// A short read would drop names, so stop rather than publish it.
if (us.length < 10_000 || other.length < 200 || british.length < 3000) throw new Error(`the lists look cut off: ${us.length}, ${other.length}, ${british.length}`);
const isoDay = (text) => new Date(text).toISOString().slice(0, 10);
const about = { fetched: new Date().toISOString(), ofac: isoDay(sdn.changed), uk: isoDay(`${uk.text.match(/Report Date: (\S+)/)[1]} UTC`), entries: { sdn: us.length, consolidated: other.length, uk: british.length } };

rmSync(folder, { recursive: true, force: true });
mkdirSync(new URL("s/", folder), { recursive: true });
const files = shards([...us, ...other, ...british]);
files.forEach((text, i) => writeFileSync(new URL(`s/${i}.txt`, folder), text));
writeFileSync(new URL("about.json", folder), JSON.stringify({ ...about, sizes: files.map((text) => text.length) }));
console.log(JSON.stringify(about), `largest file ${Math.max(...files.map((text) => text.length))} bytes`);
