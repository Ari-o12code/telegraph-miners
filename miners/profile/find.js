import { FACTS, KEYS } from "./companies.js";

export const plain = (text) => text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const LEGAL = /[,.]?\s+(?:inc|incorporated|corp|corporation|co|company|ltd|limited|llc|plc|ag|gmbh|sa|s\.a|nv|n\.v|se|ab|oyj?|asa|as|spa|s\.p\.a|bv|b\.v|kg|pty|holdings?|group)\.?$/i;
export const bare = (name) => { let text = name.trim(); for (let turn = 0; turn < 3 && LEGAL.test(text); turn += 1) text = text.replace(LEGAL, ""); return text; };

const facts = FACTS.split("\n");
export const SIZE = facts.length;
// Where each line of keys starts, so a hit leads to its facts.
const starts = new Uint32Array(SIZE);
for (let line = 1, at = KEYS.indexOf("\n"); at >= 0; line += 1, at = KEYS.indexOf("\n", at + 1)) starts[line] = at + 1;

// Each row starts with its search keys, own name first, and rows are sorted by how well known the company is.
function row(at) {
  let [low, high] = [0, SIZE - 1];
  while (low < high) { const middle = (low + high + 1) >> 1; if (starts[middle] <= at) low = middle; else high = middle - 1; }
  const end = KEYS.indexOf("\n", at);
  const [keys, sites] = KEYS.slice(starts[low], end < 0 ? undefined : end).split("|");
  const [name, staff, industry, seat, founded, about] = facts[low].split("|");
  const [count, year] = staff.split(":");
  return { main: keys.split(",")[1], sites: sites.split(",").filter(Boolean), name, staff: count ? { count: Number(count), year: Number(year) || null } : null, industry: industry || null, seat: seat || null, founded: Number(founded) || null, about };
}

function rows(needle) {
  const found = [];
  for (let at = KEYS.indexOf(needle); at >= 0 && found.length < 12;) {
    found.push(row(at));
    const next = KEYS.indexOf("\n", at);
    at = next < 0 ? -1 : KEYS.indexOf(needle, next);
  }
  return found;
}

export function fromTable({ name, domain }) {
  if (domain) {
    const own = rows(`,${domain},`);
    if (own.length) return own[0];
    // An older address can be listed as another name, and the same company often holds the .com.
    const other = [...rows(`,${plain(domain)},`), ...rows(`,${domain.split(".")[0]}.com,`)];
    if (other.length) return other[0];
  }
  const key = plain(name ?? "");
  const short = plain(bare(name ?? ""));
  if (short.length < 2) return null;
  for (const one of new Set([key, short, key.replace(/^the /, ""), short.replace(/^the /, "")])) {
    const named = rows(`,${one},`).sort((a, b) => (b.main === one ? 1 : 0) - (a.main === one ? 1 : 0));
    if (named.length) return named[0].name.length < one.length && one.startsWith(`${named[0].main} `) ? { ...named[0], name: bare(name) } : named[0];
  }
  return null;
}
