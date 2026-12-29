// Fetch the US, UN, EU, UK and Canadian sanctions lists and cut them into small files for the sanctions miner.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { details, readCanada, readEu, readOfac, readUk, readUn, shards, wallets } from "../miners/sanctions/build.js";

const OFAC = "https://www.treasury.gov/ofac/downloads";
const UK = "https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.csv";
// The address the EU publishes for anyone to use, with its public token in it.
const EU = "https://webgate.ec.europa.eu/fsd/fsf/public/files/csvFullSanctionsList_1_1/content?token=dG9rZW4tMjAxNw";
const UN = "https://scsanctions.un.org/resources/xml/en/consolidated.xml";
const CANADA = "https://www.international.gc.ca/world-monde/assets/office_docs/international_relations-relations_internationales/sanctions/sema-lmes.xml";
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

const [sdn, alt, more, cons, consAlt, uk, eu, un, canada] = await Promise.all([`${OFAC}/sdn.csv`, `${OFAC}/alt.csv`, `${OFAC}/sdn_comments.csv`, `${OFAC}/consolidated/cons_prim.csv`, `${OFAC}/consolidated/cons_alt.csv`, UK, EU, UN, CANADA].map(fetchList));
const read = { ofac: readOfac("S", sdn.text, alt.text, more.text), other: readOfac("C", cons.text, consAlt.text), un: readUn(un.text), eu: readEu(eu.text), uk: readUk(uk.text), canada: readCanada(canada.text) };
const held = wallets(read.ofac);
// A short read would drop names, so stop rather than publish it.
const least = { ofac: 10_000, other: 200, un: 700, eu: 4000, uk: 3000, canada: 4000 };
const counts = { ...Object.fromEntries(Object.entries(read).map(([name, entries]) => [name, entries.length])), wallets: held.split("\n").length };
if (Object.entries(least).some(([name, floor]) => counts[name] < floor) || counts.wallets < 500) throw new Error(`the lists look cut off: ${JSON.stringify(counts)}`);
const isoDay = (text) => new Date(text).toISOString().slice(0, 10);
const [, day, month, year] = eu.text.match(/\n(\d\d)\/(\d\d)\/(\d{4});/);
const about = { fetched: new Date().toISOString(), ofac: isoDay(sdn.changed), un: un.text.match(/dateGenerated="([\d-]{10})/)[1], eu: `${year}-${month}-${day}`, uk: isoDay(`${uk.text.match(/Report Date: (\S+)/)[1]} UTC`), canada: isoDay(canada.changed), entries: counts };

rmSync(folder, { recursive: true, force: true });
mkdirSync(new URL("s/", folder), { recursive: true });
const files = shards(Object.values(read).flat());
files.forEach((text, i) => writeFileSync(new URL(`s/${i}.txt`, folder), text));
mkdirSync(new URL("d/", folder), { recursive: true });
details(Object.values(read).flat()).forEach((text, i) => writeFileSync(new URL(`d/${i}.txt`, folder), text));
const told = Object.fromEntries(Object.entries(read).map(([name, entries]) => [name, entries.filter(({ detail }) => detail).length]));
writeFileSync(new URL("wallets.txt", folder), held);
writeFileSync(new URL("about.json", folder), JSON.stringify({ ...about, sizes: files.map((text) => text.length) }));
console.log(JSON.stringify(about), JSON.stringify({ told }), `largest file ${Math.max(...files.map((text) => text.length))} bytes`);
