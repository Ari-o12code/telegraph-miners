import { badInput, notCovered, unavailable } from "../../lib/errors.js";
import { findCountry } from "../../lib/countries.js";
import { plain, shardOf, wordsOf } from "./names.js";

const LISTS = { S: "US OFAC SDN List", C: "US OFAC Consolidated Non-SDN List", K: "UK Sanctions List" };
const UN = "UN Security Council list";
const ENOUGH = 0.85;
const DAY = 86_400_000;

// Words that come before the name in a question, and where the name ends.
const BEFORE = /^(?:please|can|could|you|check|if|whether|screen|screening|run|do|does|did|is|are|was|has|have|been|there|an?|the|name|named|person|individual|entity|company|vessel|ship|called|sanctions?|sanctioned|match(?:es)?|hits?|result|status|look|up|lookup|search|find|verify|tell|me|show|against|ofac|sdn|lists?|for|of|on|in|to|any|aml|kyc|compliance)$/i;
const AFTER = /[?!]|[\s,]+(?:(?:is|are|was|has|have|been|currently|now)\s+)*(?:(?:on|in|under|against|by|from)\s+(?:the|any|a|an|us|u\.s\.|uk|un|eu|ofac|sdn|hmt|ofsi|global|current|major|international|sanctions?)\b|appears?\b|show(?:s|ing)?\s+up|sanction(?:s|ed)?\b|listed\b|designated\b|match(?:es|ed)?\b|(?:for|and)\s+sanctions?\b).*$/i;

export function parseName(text) {
  const quoted = text.match(/["“]([^"”]{2,120})["”]/)?.[1] ?? text.match(/(?:^|\s)'([^']{3,120})'(?=[\s?.!,]|$)/)?.[1];
  let name = quoted ?? text;
  // A bare name goes through as it is. Only a question is cut down to the name in it.
  if (!quoted && /\?|\b(?:sanction|ofac|sdn|screen|check|listed|watchlist)|\bon the\b/i.test(text)) {
    const words = text.trim().split(/\s+/);
    while (words.length > 1 && BEFORE.test(words[0].replace(/[,:]$/, ""))) words.shift();
    name = words.join(" ").replace(AFTER, "").replace(/[?!:;]+|\.$/g, " ");
  }
  name = name.replace(/\([^)]*\)/g, " ").replace(/,?\s*\b(?:born|dob|date of birth|nationality)\b.*$/i, "").replace(/\s+/g, " ").replace(/^[\s,.-]+|[\s,-]+$/g, "");
  if (plain(name).length < 2) throw badInput("name must be the name of a person, company, group or ship, in Latin letters.");
  if (findCountry(name)) throw notCovered(`${name} is a country. This checks the names of people, companies, groups and ships.`);
  return name.slice(0, 160);
}

function near(a, b) {
  if (a === b) return 1;
  const allowed = Math.min(a.length, b.length) >= 8 ? 2 : Math.min(a.length, b.length) >= 5 ? 1 : 0;
  if (allowed === 0 || Math.abs(a.length - b.length) > allowed) return 0;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] <= allowed ? 0.9 : 0;
}

// 1 is every word the same. Words missing from the list's name cost more than extra ones in it.
export function score(asked, listed) {
  const left = [...listed];
  let sum = 0;
  let hits = 0;
  for (const word of asked) {
    let best = 0;
    let at = -1;
    left.forEach((other, i) => { const like = near(word, other); if (like > best) { best = like; at = i; } });
    if (at >= 0) { left.splice(at, 1); hits += 1; }
    sum += best;
  }
  const covers = sum / asked.length;
  const covered = sum / listed.length;
  return { hits, covered, value: Math.round((covers * 0.7 + Math.min(covered, 1) * 0.3) * 100) / 100 };
}

async function readFile(env, path) {
  const response = await env.LISTS.fetch(new Request(`https://lists.internal/${path}`)).catch(() => null);
  if (response?.status !== 200) throw unavailable("The sanctions lists can't be read right now. Try again shortly.");
  return response.text();
}

const longDay = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export async function screen({ name: text }, env, now = Date.now()) {
  const name = parseName(text);
  const words = wordsOf(name);
  const about = JSON.parse(await readFile(env, "about.json"));
  // The lists are refreshed daily. An old copy could miss a new entry.
  if (now - Date.parse(about.fetched) > 7 * DAY) throw unavailable("The copy of the sanctions lists is more than a week old, so I can't answer from it.");
  // A match shares nearly every word, so the three rarest words find it.
  const wanted = [...new Set(words.map(shardOf))].sort((a, b) => about.sizes[a] - about.sizes[b]).slice(0, 3);
  const files = await Promise.all(wanted.map((shard) => readFile(env, `s/${shard}.txt`)));
  const found = new Map();
  for (const file of files) {
    for (const line of file.split("\n")) {
      if (!line) continue;
      const [key, alias, list, id, kind, main, programme, added, born, un] = line.split("\t");
      const { hits, covered, value } = score(words, wordsOf(key));
      if (hits === 0) continue;
      const code = `${list}${id}`;
      if (value > (found.get(code)?.value ?? 0)) found.set(code, { value, hits, covered, alias, list, id, kind, main, programme, added, born, un: un === "1" });
    }
  }
  const all = [...found.values()].sort((a, b) => b.value - a.value || (a.alias ? 1 : 0) - (b.alias ? 1 : 0));
  // One word alone is too little to name a person.
  const single = words.length === 1;
  const good = all.filter(({ value, kind, covered }) => value >= ENOUGH && (!single || covered >= 0.99 || (kind !== "person" && covered >= 0.5)));
  const checked = `the US OFAC lists (published ${longDay(about.ofac)}) and the UK Sanctions List (${longDay(about.uk)}), which includes UN listings`;
  const base = { name, list_dates: { ofac: about.ofac, uk: about.uk }, lists_checked: [LISTS.S, LISTS.C, LISTS.K, `${UN} (through the UK list)`], source: "US Treasury OFAC and the UK Foreign, Commonwealth & Development Office" };
  const show = (entry) => ({ list: LISTS[entry.list], entry: entry.main, ...(entry.alias ? { matched_alias: entry.alias } : {}), kind: entry.kind, programme: entry.programme, entry_id: entry.id, date: entry.added || about.ofac, date_is: entry.added ? "designated" : "list published", ...(entry.born ? { born: entry.born } : {}), match_score: entry.value });
  if (good.length === 0) {
    const surname = single ? all.filter(({ kind, hits }) => kind === "person" && hits > 0).length : 0;
    const hint = surname > 0 ? ` One word is too little to check: it is part of ${surname} listed ${surname === 1 ? "person's name" : "people's names"}, so give the full name.` : all[0]?.value >= 0.6 && all[0].hits > 1 ? ` The closest entry is ${all[0].main} on the ${LISTS[all[0].list]}, which is not the same name.` : "";
    return {
      ...base, matched: false, matches: [], lists: [], match_score: single ? 0 : all[0]?.value ?? 0,
      answer: `No name match found for "${name}" on ${checked}.${hint} This checks names only, so it doesn't prove that a person or company is clear.`,
    };
  }
  const top = [];
  for (const list of ["S", "C", "K"]) top.push(...good.filter((entry) => entry.list === list).slice(0, 2));
  const best = ["S", "C", "K"].map((list) => good.find((entry) => entry.list === list)).filter((entry, _, [first]) => entry && !(entry.list === "C" && entry.main === first?.main)).sort((a, b) => b.value - a.value);
  const say = (entry) => `the ${LISTS[entry.list]}: ${entry.main}${entry.alias ? `, also listed as ${entry.alias}` : ""} (${[entry.programme, entry.born && `born ${entry.born}`, entry.added ? `designated ${longDay(entry.added)}` : `list published ${longDay(about.ofac)}`].filter(Boolean).join(", ")})`;
  const others = good.filter((entry) => !best.some(({ main }) => main === entry.main)).length;
  const lists = [...new Set([...best.map(({ list }) => LISTS[list]), ...(best.some(({ un }) => un) ? [UN] : [])])];
  return {
    ...base, matched: true, matches: top.map(show), lists, match_score: good[0].value, total_matches: good.length,
    answer: `Name match found for "${name}" on ${best.map(say).join("; and on ")}.${best.some(({ un }) => un) ? " The UN Security Council lists that one too." : ""}${others > 0 ? ` ${others} other ${others === 1 ? "entry has" : "entries have"} a similar name.` : ""} A name match alone doesn't show that it is the same ${best[0].kind === "person" ? "person" : "party"}, so compare the details.`,
  };
}
