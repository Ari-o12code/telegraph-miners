import { badInput, notCovered, unavailable } from "../../lib/errors.js";
import { findCountry } from "../../lib/countries.js";
import { plain, shardOf, telling, walletKey, wordsOf } from "./names.js";

const LISTS = { S: "US OFAC SDN List", C: "US OFAC Consolidated Non-SDN List", N: "UN Security Council Consolidated List", E: "EU Consolidated Financial Sanctions List", K: "UK Sanctions List", A: "Canadian Autonomous Sanctions List" };
const DATED = { S: "ofac", C: "ofac", N: "un", E: "eu", K: "uk", A: "canada" };
const ENOUGH = 0.85;
const DAY = 86_400_000;
const SHORT = { ofac: "US OFAC", un: "UN", eu: "EU", uk: "UK", canada: "Canadian" };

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
  name = name.replace(/\([^)]*\)/g, " ").replace(/,?\s*\b(?:born|dob|date of birth|nationality)\b.*$/i, "").replace(/\s+/g, " ").replace(/^[\s,.-]+|[\s,-]+$/g, "")
    .replace(/^(?:the\s+)?(?:(?:motor\s+)?vessel|ship|tanker|m\/?[vt]|company|entity|individual|person)\s+(?=\S)/i, "");
  if (plain(name).length < 2) throw badInput("name must be the name of a person, company, group or ship, in Latin letters.");
  if (findCountry(name)) throw notCovered(`${name} is a country. This checks the names of people, companies, groups and ships.`);
  return name.slice(0, 160);
}

function near(a, b) {
  if (a === b) return 1;
  if (/\d/.test(a) || /\d/.test(b)) return 0;
  if (Math.abs(a.length - b.length) > 2) return 0;
  const allowed = Math.min(a.length, b.length) >= 8 ? 2 : Math.min(a.length, b.length) >= 4 ? 1 : 0;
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

const WALLET = /(?<![A-Za-z0-9])(?:0x[0-9a-f]{40}|bc1[0-9a-z]{25,87}|ltc1[0-9a-z]{25,87}|(?=[A-Za-z0-9]*\d)[1-9A-HJ-NP-Za-km-z]{26,95})(?![A-Za-z0-9])/i;
const SOURCE = "US Treasury OFAC, the UN Security Council, the European Commission, the UK Foreign, Commonwealth & Development Office and Global Affairs Canada";

const entryOf = (cells) => { const [list, id, kind, main, programme, added, born] = cells; return { list, id, kind, main, programme, added, born }; };

// The lists a question names, so the answer can start with them.
const NAMED = { ofac: /\bofac\b|\bsdn\b|\bus(?:a)?\b(?= (?:treasury|sanction|list|consolidated))|\btreasury\b/i, un: /\bUN(?:SC)?\b|united nations|security council/, eu: /\bEU\b|european union|european commission/, uk: /\bUK\b|\bhmt\b|hm treasury|\bofsi\b|united kingdom|british/i, canada: /\bcanad|\bsema\b/i };
const askedFor = (question) => Object.keys(NAMED).filter((list) => NAMED[list].test(question));
const BORN = /\b(?:born|dob|d\.o\.b\.?|date of birth|birth year|year of birth)\b\D{0,20}(?:\d{1,2}\D{1,12}){0,2}((?:19|20)\d\d)\b/i;

const percent = (value) => `${Math.round(value * 100)}%`;
const joined = (names, word) => names.join(", ").replace(/, ([^,]+)$/, ` ${word} $1`);

async function findWallet(address, env, about, base) {
  const key = walletKey(address);
  const line = (await readFile(env, "wallets.txt")).split("\n").find((row) => row.startsWith(`${key}\t`));
  const common = { ...base, name: address, lists_checked: [LISTS.S], source: "US Treasury OFAC" };
  if (!line) return { ...common, matched: false, matches: [], lists: [], match_score: 0, answer: `No match. Wallet ${address} is not among the crypto addresses that OFAC has published on the ${LISTS.S} (list of ${longDay(about.ofac)}). OFAC doesn't publish every address a listed party uses, so this doesn't prove the wallet is clear.` };
  const entry = entryOf(line.split("\t").slice(1));
  return {
    ...common, matched: true, lists: [LISTS.S], match_score: 1, total_matches: 1,
    matches: [{ list: LISTS.S, entry: entry.main, kind: "wallet", programme: entry.programme, entry_id: entry.id, date: about.ofac, date_is: "list published", match_score: 1 }],
    answer: `Yes, an exact match. Wallet ${address} is on the ${LISTS.S} (list of ${longDay(about.ofac)}) as an address of ${entry.main}, under the ${entry.programme} programme. Match confidence 100%.`,
  };
}

async function search(words, env, about) {
  // A match shares nearly every word, so the three rarest words find it.
  const wanted = [...new Set(words.map(shardOf))].sort((a, b) => about.sizes[a] - about.sizes[b]).slice(0, 3);
  const files = await Promise.all(wanted.map((shard) => readFile(env, `s/${shard}.txt`)));
  const found = new Map();
  for (const file of files) {
    for (const line of file.split("\n")) {
      if (!line) continue;
      const [key, alias, ...rest] = line.split("\t");
      const { hits, covered, value } = score(words, telling(key));
      if (hits === 0) continue;
      const entry = entryOf(rest);
      const code = `${entry.list}${entry.id}`;
      if (value > (found.get(code)?.value ?? 0)) found.set(code, { ...entry, alias, value, covered });
    }
  }
  return [...found.values()].sort((a, b) => b.value - a.value || (a.alias ? 1 : 0) - (b.alias ? 1 : 0));
}

export async function screen({ name: text, question = "" }, env, now = Date.now()) {
  const wallet = text.match(WALLET)?.[0];
  const imo = text.match(/\bIMO\D{0,12}(\d{7})(?!\d)/i)?.[1];
  const name = wallet ? "" : imo ? `IMO ${imo}` : parseName(text);
  const about = JSON.parse(await readFile(env, "about.json"));
  // The lists are refreshed daily. An old copy could miss a new entry.
  if (now - Date.parse(about.fetched) > 7 * DAY) throw unavailable("The copy of the sanctions lists is more than a week old, so I can't answer from it.");
  const base = { name, matched: false, matches: [], lists: [], match_score: 0, lists_checked: Object.values(LISTS), list_dates: { ofac: about.ofac, un: about.un, eu: about.eu, uk: about.uk, canada: about.canada }, source: SOURCE };
  if (wallet) return findWallet(wallet, env, about, base);

  const words = wordsOf(name);
  const all = await search(words, env, about);
  // One word alone counts only when it is the whole name on the list.
  const single = words.length === 1;
  const good = all.filter(({ value, covered }) => value >= ENOUGH && (!single || covered >= 0.9));
  const asked = askedFor(`${text} ${question}`);
  const order = [...asked, ...Object.keys(SHORT).filter((list) => !asked.includes(list))];
  const from = (entries) => new Set(entries.map(({ list }) => DATED[list]));
  const year = `${text} ${question}`.match(BORN)?.[1];

  const show = (entry) => ({ list: LISTS[entry.list], entry: entry.main, ...(entry.alias ? { matched_alias: entry.alias } : {}), kind: entry.kind, programme: entry.programme, entry_id: entry.id, date: entry.added || about[DATED[entry.list]], date_is: entry.added ? "designated" : "list published", ...(entry.born ? { born: entry.born } : {}), match_score: entry.value });
  const say = (entry) => `${LISTS[entry.list]}: ${entry.main}${entry.alias ? `, also listed as ${entry.alias}` : ""} (${[entry.programme, entry.born && `born ${entry.born}`, entry.added ? `designated ${longDay(entry.added)}` : `list of ${longDay(about[DATED[entry.list]])}`, `match confidence ${percent(entry.value)}`].filter(Boolean).join(", ")})`;

  if (good.length === 0) {
    const where = asked.length > 0 ? `the ${joined(asked.map((list) => SHORT[list]), "or")} sanctions ${asked.length === 1 ? "list" : "lists"} you asked about${asked.length < order.length ? `, or on the ${joined(order.slice(asked.length).map((list) => SHORT[list]), "or")} ${order.length - asked.length === 1 ? "list" : "lists"}` : ""}` : `the ${joined(order.map((list) => SHORT[list]), "or")} sanctions lists`;
    const near = all[0];
    const hint = !near || imo || (!single && near.value < 0.6) ? ` No listed ${imo ? "ship has that number" : "name comes close to it"}.`
      : single ? ` One word is too little to check. It is part of ${all.length} longer listed ${all.length === 1 ? "name" : "names"}, such as ${near.main} on the ${LISTS[near.list]}, so give the full name.`
        : ` The closest listed name is on the ${LISTS[near.list]}: ${near.main}${near.alias ? `, also listed as ${near.alias}` : ""}, with ${percent(near.value)} similarity, which is below the ${percent(ENOUGH)} needed to count as a match.`;
    return { ...base, match_score: near && !single ? near.value : 0, answer: `No match. "${name}" is not on ${where}, exactly or with a close spelling.${hint} This checks names only, so it doesn't prove that a person or company is clear.` };
  }

  // The best entry on each list, leaving out one that OFAC carries on both of its lists.
  const best = Object.keys(LISTS).map((list) => good.find((entry) => entry.list === list)).filter((entry, _, picked) => entry && !(entry.list === "C" && picked[0]?.main === entry.main))
    .sort((a, b) => asked.includes(DATED[b.list]) - asked.includes(DATED[a.list]) || b.value - a.value || order.indexOf(DATED[a.list]) - order.indexOf(DATED[b.list]));
  const top = Object.keys(LISTS).flatMap((list) => good.filter((entry) => entry.list === list).slice(0, 2));
  const others = good.filter((entry) => !best.some(({ main }) => main === entry.main)).length;
  // One word can sit inside a longer listed name, so that list isn't called clear.
  const partly = single ? from(all) : new Set();
  const absent = order.filter((list) => !from(good).has(list) && !partly.has(list)).map((list) => SHORT[list]);
  const longer = [...partly].filter((list) => !from(good).has(list)).map((list) => ` The word is part of a longer name on the ${SHORT[list]} list, ${all.find((entry) => DATED[entry.list] === list).main}.`).join("");
  const born = !year || !best[0].born ? "" : year === best[0].born ? ` The birth year you gave, ${year}, agrees with the first entry.` : ` You gave ${year} as the birth year, but the first entry says ${best[0].born}, so it may be someone else.`;
  const listed = `${best.length} sanctions ${best.length === 1 ? "list" : "lists"}`;
  const kind = `${best[0].value === 1 ? "an exact" : "a close"} name match`;
  const verdict = asked.length === 0 || asked.includes(DATED[best[0].list]) ? `Yes, ${kind}. "${name}" matches ${listed}.` : `No match on the ${joined(asked.map((list) => SHORT[list]), "or")} ${asked.length === 1 ? "list" : "lists"} you asked about, but "${name}" has ${kind} on ${listed}.`;
  return {
    ...base, matched: true, matches: top.map(show), lists: best.map(({ list }) => LISTS[list]), match_score: good[0].value, total_matches: good.length,
    answer: `${verdict} ${best.map(say).join(". ")}.${absent.length > 0 ? ` No match on the ${joined(absent, "or")} ${absent.length === 1 ? "list" : "lists"}.` : ""}${longer}${born}${others > 0 ? ` ${others} other ${others === 1 ? "entry has" : "entries have"} a similar name.` : ""} A name match alone doesn't show that it is the same ${best[0].kind === "person" ? "person" : "party"}, so compare the details.`,
  };
}
