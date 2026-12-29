import { COMPANIES } from "./companies.js";

export const plain = (text) => text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const LEGAL = /[,.]?\s+(?:inc|incorporated|corp|corporation|co|company|ltd|limited|llc|plc|ag|gmbh|sa|s\.a|nv|n\.v|se|ab|oyj?|asa|as|spa|s\.p\.a|bv|b\.v|kg|pty|holdings?|group)\.?$/i;
export const bare = (name) => { let text = name.trim(); for (let turn = 0; turn < 3 && LEGAL.test(text); turn += 1) text = text.replace(LEGAL, ""); return text; };

export const SIZE = COMPANIES.split("\n").length - 2;

// Each row starts with its search keys, own name first, and rows are sorted by how well known the company is.
function row(at) {
  const start = COMPANIES.lastIndexOf("\n", at) + 1;
  const end = COMPANIES.indexOf("\n", at);
  const [keys, sites, name, staff, industry, seat, founded, about] = COMPANIES.slice(start, end).split("|");
  const [count, year] = staff.split(":");
  return { main: keys.split(",")[1], sites: sites.split(",").filter(Boolean), name, staff: count ? { count: Number(count), year: Number(year) || null } : null, industry: industry || null, seat: seat || null, founded: Number(founded) || null, about };
}

function rows(needle) {
  const found = [];
  for (let at = COMPANIES.indexOf(needle); at >= 0 && found.length < 12; at = COMPANIES.indexOf(needle, COMPANIES.indexOf("\n", at))) found.push(row(at));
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
