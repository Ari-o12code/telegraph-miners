import { TtlCache } from "../../lib/cache.js";
import { clean } from "../../lib/model.js";
import { pagesOn } from "../../lib/results.js";
import { edgeCache, fetchJson } from "../../lib/upstream.js";
import { plain as lower } from "../../lib/countries.js";
import { NBA, NFL, NHL, OLDER } from "./teams.js";

const plain = (text) => lower(text).replace(/ø/g, "o").replace(/ł/g, "l").replace(/đ/g, "d").replace(/ß/g, "ss").replace(/æ/g, "ae").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, " ").trim();
// Accents and marks taken off, as the index is searched.
export const simple = plain;
const EXTRA = new Set("fc cf ac as sc ss us afc ssc bk sv vfb vfl tsg rc rcd cd ud sd ca cs fk sk sk if nk hsc osc ogc aj ea sm uc acf bc calcio club de the futbol football 1 1909 1913 1928 1919 1910 1907 1899 1846".split(" "));
const core = (name) => { const words = plain(name).split(" "); const kept = words.filter((word) => !EXTRA.has(word)); return (kept.length ? kept : words).join(" "); };
// The file name of a team, which its other spellings share.
export const slug = (name, group) => (group === "club" ? core(name) : plain(name)).replaceAll(" ", "-") || "x";

const ALIAS = { usa: "united states", us: "united states", usmnt: "united states", holland: "netherlands", czechia: "czech republic", "ivory coast": "ivory coast", "cote d ivoire": "ivory coast", korea: "south korea", "korea republic": "south korea", uae: "united arab emirates", "west germany": "germany", "soviet union": "russia", ussr: "russia", turkiye: "turkey", "cape verde": "cape verde", inter: "internazionale milano", "inter milan": "internazionale milano", internazionale: "internazionale milano", psg: "paris saint germain", "man utd": "manchester united", "man united": "manchester united", "man city": "manchester city", spurs: "tottenham hotspur", wolves: "wolverhampton wanderers", "bayern munich": "bayern munchen", bayern: "bayern munchen", "atletico madrid": "atletico madrid", "sporting lisbon": "sporting cp", "sporting": "sporting cp", cologne: "koln", gladbach: "borussia monchengladbach", dortmund: "borussia dortmund", leverkusen: "bayer 04 leverkusen", barca: "barcelona", napoli: "napoli", "red star belgrade": "crvena zvezda", canes: "carolina hurricanes", habs: "montreal canadiens", sixers: "philadelphia 76ers", blazers: "portland trail blazers", dbacks: "arizona diamondbacks", "white sox": "chicago white sox", "red sox": "boston red sox", "los angeles galaxy": "la galaxy" };
const inside = (all, some) => some.every((word) => all.includes(word));
function closeness(asked, name) {
  const options = [asked, ALIAS[plain(asked)] ?? ALIAS[core(asked)]].filter(Boolean).map((one) => core(one).split(" "));
  const own = core(name).split(" ");
  return Math.max(...options.map((words) => (words.join(" ") === own.join(" ") ? 3 : inside(own, words) ? 2 : inside(words, own) ? 1.5 : 0)));
}
const LEAGUE = [["mlb", /\b(?:mlb|baseball|innings?|runs|world series)\b/i], ["nhl", /\b(?:nhl|hockey|stanley cup|puck)\b/i], ["nba", /\b(?:nba|basketball)\b/i], ["nfl", /\b(?:nfl|super bowl|touchdowns?|gridiron)\b/i], ["nation", /\b(?:friendly|international|world cup|nations|euro|copa america|qualif\w*|senior men|national team)\b/i], ["club", /\b(?:serie [ab]|premier league|bundesliga|la liga|ligue [12]|eredivisie|championship|champions league|european cup|fa cup|league cup|first division|mls|fc|cf)\b/i]];
const NAMES = { mlb: "MLB", nhl: "the NHL", nba: "the NBA", nfl: "the NFL" };

const shelf = new TtlCache();
const open = (files, name) => shelf.get(name, 60 * 60_000, async () => { const response = await files.fetch(`https://files/${name}`); if (response.status !== 200) { await response.body?.cancel(); return ""; } return response.text(); });
const COMMON = /^(?:united|city|town|county|athletic|real|sporting|racing|state|new|san|los|saint|york|national|republic|south|north|west|east|albion|rovers|wanderers|stars|and|the|of|deportivo|union|olympique|borussia|dynamo|dinamo|inter|red|white|blue|golden|green|black|maple|trail|bay|angeles|kansas|tampa|central|african|islands|day|june|july|april|march|august|october|november|december|january|february|september|final|score|result|game|match|won|win|who|what|did|for|on|in|at|was|playoffs?|league|season|against|series|cup|goals|points|runs|after|both|each|team|teams)$/;
// Only the lines of the index that hold one of the words: reading them all takes too long for one call.
async function lines(files, words) {
  const all = `\n${await open(files, "index.txt")}\n`;
  const rare = words.filter((word) => word.length > 1 && !COMMON.test(word));
  const found = new Set();
  for (const word of new Set(rare.length ? rare : words.filter((one) => one.length > 2))) for (let at = all.indexOf(word); at >= 0 && found.size < 400; at = all.indexOf(word, at + 1)) { const from = all.lastIndexOf("\n", at) + 1; at = all.indexOf("\n", at); found.add(all.slice(from, at)); }
  return [...found].map((line) => { const [file, names, decades] = line.split("|"); return { file, group: file.split("-")[0], names: names.split(";"), decades: decades.split(",") }; });
}
const wordsOf = (team) => [team, ALIAS[plain(team)] ?? ALIAS[core(team)]].filter(Boolean).flatMap((one) => core(one).split(" "));

const near = (date, day) => Math.abs(Date.parse(date) - Date.parse(day)) <= 86_400_000;
const said = (event) => (/^friendly$/i.test(event) ? "in a friendly" : NAMES[event.toLowerCase()] ? `in ${NAMES[event.toLowerCase()]}` : /^(?:MLB|Serie|La Liga|Primera|Ligue|Major|English League)/.test(event) ? `in ${event}` : /^(?:English|Italian|German|French|Spanish|Scottish|Dutch|Portuguese|Belgian|Turkish|Swiss|Austrian|Greek)/.test(event) ? `in the ${event}` : event ? `in the ${event}` : "");
const shaped = (row) => {
  const [date, event, home, away, a, b, neutral, note = ""] = row.split("|");
  const [first, second = ""] = note.split("~");
  const pens = [first, second].find((one) => /shoot-out/.test(one));
  const extra = [first, second].find((one) => /after (?:extra time|overtime)/.test(one));
  const which = /game of two/.test(first) ? first : "";
  const place = /, /.test(first) && !pens ? first : "";
  return { names: [home, away], score: [Number(a), Number(b)], home, neutral: neutral === "n", date, league: null, where: said(event), winner: pens && a === b ? (pens.startsWith(home) ? home : away) : null, note: `${extra ? ` It finished ${extra}.` : ""}${pens ? ` ${pens[0].toUpperCase()}${pens.slice(1)}.` : ""}${which ? ` That was the ${which} that day.` : ""}${neutral === "n" && place ? ` It was played in ${place}.` : ""}` };
};

function pick(rows, { day, month, year, text, closest }) {
  let list = rows;
  // A night game can carry the next day's date, so a series also shows the game before.
  const eve = day ? rows.filter((row) => /^MLB|series/i.test(row.split("|")[1]) && Date.parse(day) - Date.parse(row.slice(0, 10)) === 86_400_000).at(-1) : null;
  if (day) { const same = list.filter((row) => row.startsWith(day)); const close = list.filter((row) => near(row.slice(0, 10), day)); list = same.length ? same : close.length ? close : list.filter((row) => Math.abs(Date.parse(row.slice(0, 10)) - Date.parse(day)) <= 3 * 86_400_000); }
  else if (month) list = list.filter((row) => row.slice(0, 10) >= month[0] && row.slice(0, 10) <= month[1]);
  else if (year) list = list.filter((row) => row.startsWith(year));
  if (!list.length) return null;
  if (closest) { const gap = (row) => Math.abs(Date.parse(row.slice(0, 10)) - Date.parse(closest)); return { row: list.reduce((a, b) => (gap(b) < gap(a) ? b : a)), count: 1, all: [] }; }
  // A competition named in the request picks between meetings.
  const words = plain(text).split(" ");
  const score = (row) => { const event = plain(row.split("|")[1]).split(" ").filter((word) => word.length > 2); return event.length ? event.filter((word) => words.includes(word)).length / event.length : 0; };
  const best = Math.max(...list.map(score));
  if (best >= 0.6 && !day) list = list.filter((row) => score(row) === best);
  return { row: list.at(-1), count: list.length, all: list, eve: eve === list.at(-1) ? null : eve };
}

// Two teams that met before: the open records first, then the season pages.
// The meeting of two teams closest to a day on which the records show none.
export async function nearGame({ teams, text, day }, files) {
  const years = [-1, 0, 1].map((step) => String(Number(day.slice(0, 4)) + step));
  const found = [];
  for (const year of years) { const one = await pastGame({ teams, text, year, today: `${year}-12-31`, closest: day }, files).catch(() => null); if (one) found.push(one); }
  const gap = ({ date }) => Math.abs(Date.parse(date) - Date.parse(day));
  return found.sort((a, b) => gap(a) - gap(b))[0] ?? null;
}

export async function pastGame({ teams, text, day, month, year, today, closest }, files) {
  const wanted = LEAGUE.filter(([, words]) => words.test(text)).map(([group]) => group);
  const when = day ?? month?.[0] ?? (year ? `${year}-01-01` : null);
  if (files) {
    const near = await Promise.all(teams.map((team) => lines(files, wordsOf(team))));
    const rated = teams.map((team, at) => near[at].map((row) => ({ row, score: Math.max(...row.names.map((name) => closeness(team, name))) })).filter(({ score }) => score > 0));
    const pairs = [];
    for (const one of rated[0]) for (const two of rated[1]) if (one.row.group === two.row.group && one.row.file !== two.row.file) pairs.push({ one: one.row, two: two.row, score: one.score + two.score + (wanted.includes(one.row.group) ? 2 : 0) });
    const seen = [];
    for (const { one, two, score } of pairs.sort((x, y) => y.score - x.score).slice(0, 14)) {
      const decades = when ? one.decades.filter((decade) => decade === when.slice(0, 3) || (day && decade === String(Number(year ?? day.slice(0, 4))).slice(0, 3))) : one.decades.slice(-2).reverse();
      for (const decade of decades) {
        const list = (await open(files, `${one.file}.${decade}.txt`)).split("\n").filter((row) => { const [, , home, away] = row.split("|"); return (one.names.includes(home) && two.names.includes(away)) || (one.names.includes(away) && two.names.includes(home)); });
        const found = pick(list, { day, month, year, text, closest });
        if (found) { seen.push({ ...found, score }); break; }
      }
      if (seen.length && (day || seen.length > 2)) break;
    }
    const best = seen.sort((x, y) => y.score - x.score || y.row.localeCompare(x.row))[0];
    if (best) return { ...shaped(best.row), eve: best.eve ? shaped(best.eve) : null, count: best.count, others: best.all.slice(0, -1).slice(-2).map(shaped), sources: [one2source(best.row)] };
  }
  if (closest) return year === closest.slice(0, 4) && wanted.some((one) => /^(?:nhl|nba|nfl)$/.test(one)) ? fromSeasons({ teams, year, today, wanted, closest }) : null;
  if (!when) return null;
  return (await fromSeasons({ teams, text, day, month, year, today, wanted })) ?? (wanted.some((one) => /^(?:mlb|nhl|nba|nfl|nation)$/.test(one)) ? null : fromClubs({ teams, day, month, year }));
}
const one2source = () => "open records of past results";

// One team and a day, when only one is named.
export async function pastDay({ text, day }, files) {
  if (!files) return null;
  const said = ` ${plain(text)} `;
  const rows = (await lines(files, said.trim().split(" ").filter((word) => word.length > 3))).map((row) => ({ row, score: Math.max(...row.names.map((name) => { const full = plain(name); const nick = row.group === "club" ? core(name) : full.split(" ").at(-1); return said.includes(` ${full} `) ? full.length + 10 : nick.length > 3 && said.includes(` ${nick} `) ? nick.length : 0; })) })).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score).slice(0, 8);
  for (const { row } of rows) {
    const list = (await open(files, `${row.file}.${day.slice(0, 3)}.txt`)).split("\n").filter((line) => line.startsWith(day));
    if (list.length) return { ...shaped(list.at(-1)), count: list.length, others: list.slice(0, -1).map(shaped), sources: [one2source(list[0])] };
  }
  return null;
}

// Summer games end a hockey or basketball season, and the 2020 season ran into autumn.
const startsIn = (league, start, month) => (league === "nfl" ? month >= 7 : month >= (start === 2019 && month === 9 ? 10 : 9));
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const FULL = { nhl: NHL, nba: [...new Set(Object.values(NBA))], nfl: [...new Set([...Object.values(NFL), ...OLDER.nfl])] };
const SHARED = { nhl: /^new york$/, nba: /^los angeles$/, nfl: /^(?:new york|los angeles)$/ };
const hue = (row) => { const hex = row.match(/(?:background|bgcolor)[^#\n]{0,14}#?([0-9a-f]{6}|[0-9a-f]{3})\b/i)?.[1]; if (!hex) return null; const [r, g, b] = hex.length === 3 ? [...hex].map((one) => Number.parseInt(one, 16)) : hex.match(/../g).map((one) => Number.parseInt(one, 16)); return g > r && g >= b ? true : r > g ? false : null; };
export function readLog(source, { mine, theirs, league, start }) {
  const nick = plain(theirs).split(" ").at(-1);
  const city = plain(theirs).split(" ").slice(0, /(?:red wings|maple leafs|blue jackets|golden knights|trail blazers|north stars|football team)$/.test(plain(theirs)) ? -2 : -1).join(" ");
  const games = [];
  for (const row of source.split(/\n\|-/)) {
    if (row.length > 2500) continue;
    const text = row.replace(/<!--.*?-->|<ref.*?(?:<\/ref>|\/>)/gs, "").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/'{2,}/g, "").replace(/<br\s*\/?>/gi, " ");
    const own = text.match(/date=(\d{4})(\d\d)(\d\d)/);
    const date = text.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})\b/i);
    if (!own && !date) continue;
    const month = own ? Number(own[2]) : MONTHS.indexOf(date[1].toLowerCase()) + 1;
    const iso = own ? `${own[1]}-${own[2]}-${own[3]}` : `${startsIn(league, start, month) ? start : start + 1}-${String(month).padStart(2, "0")}-${date[2].padStart(2, "0")}`;
    const flat = ` ${plain(text)} `;
    const names = flat.includes(` ${nick} `) || flat.includes(` ${plain(theirs)} `);
    if (!names && !(city && !SHARED[league].test(city) && flat.includes(` ${city} `))) continue;
    const cellsOf = text.split(/\|\||\n\s*[|!]/).map((cell) => cell.replace(/^\s*(?:style|align|bgcolor|class)="[^"]*"\s*\|/i, "").trim());
    const board = text.match(/pf=(\d+)\|pa=(\d+)/);
    const cell = board ? null : cellsOf.slice(1).map((one) => one.match(/^(?:([WLTD])\b[,. ]*)?(\d{1,3})\s?[–-]\s?(\d{1,3})(?!\s?[–-]\s?\d)(?:\s*\(?(OT|SO|\d?OT|2OT)\)?)?/i)).find(Boolean);
    if (!board && !cell) continue;
    const pair = board ? [Number(board[1]), Number(board[2])] : [Number(cell[2]), Number(cell[3])];
    const letter = cell?.[1] ?? cellsOf.find((one) => /^(?:W|L|T|OTL|SOL)$/.test(one));
    const won = board ? pair[0] > pair[1] : letter ? /^W/i.test(letter) : /\{\{game-won/i.test(row) ? true : /\{\{game-(?:lost|ot|so)/i.test(row) ? false : hue(row);
    const [high, low] = [Math.max(...pair), Math.min(...pair)];
    // A series count is not a score.
    if (league === "nba" && low < 40) continue;
    if (won === null && high !== low) continue;
    const here = cellsOf.findIndex((one) => has(one, theirs, nick, city));
    const us = cellsOf.findIndex((one, at) => at !== here && has(one, mine, plain(mine).split(" ").at(-1), plain(mine).split(" ").slice(0, -1).join(" ")) && one.length < 60);
    const away = cellsOf.some((one) => /^(?:@|at\s|vs\.? @)/i.test(one)) || (us >= 0 && here >= 0 && us < here && us > 0);
    const [a, b] = high === low ? [high, low] : won ? [high, low] : [low, high];
    const over = `${cellsOf.join(" | ")}`.match(/\b(SO|shoot-?out)\b/) ? " It was settled in a shoot-out." : /(?:^|[|(\s])\d?OT\b/.test(cellsOf.join(" | ")) ? " It went to overtime." : "";
    games.push({ names: away ? [theirs, mine] : [mine, theirs], score: away ? [b, a] : [a, b], home: away ? theirs : mine, neutral: false, date: iso, league: null, where: `in ${NAMES[league]}`, winner: null, note: over });
  }
  return games;
}
const has = (cell, full, nick, city) => { const flat = ` ${plain(cell)} `; return flat.includes(` ${plain(full)} `) || flat.includes(` ${nick} `) || (city.length > 3 && flat.includes(` ${city} `)); };

async function pageOf(title) {
  const { data } = await fetchJson(`https://en.wikipedia.org/w/api.php?${new URLSearchParams({ action: "query", format: "json", prop: "revisions", rvprop: "content", rvslots: "main", titles: title, redirects: "1" })}`, { hosts: ["en.wikipedia.org"], name: "Wikipedia", timeoutMs: 9000, maxBytes: 2_000_000, cf: edgeCache(86_400) });
  return Object.values(data?.query?.pages ?? {})[0]?.revisions?.[0]?.slots?.main?.["*"] ?? "";
}
async function fromSeasons({ teams, day, month, year, today, wanted, closest }) {
  const gap = ({ date }) => Math.abs(Date.parse(date) - Date.parse(closest));
  const when = day ?? month?.[0] ?? `${year}-12-31`;
  let reads = 0;
  const found = [];
  for (const league of ["nhl", "nba", "nfl"].sort((a, b) => Number(wanted.includes(b)) - Number(wanted.includes(a)))) {
    const [ours, others] = teams.map((team) => FULL[league].map((name) => ({ name, score: closeness(team, name) })).filter(({ score }) => score >= 1.5).sort((a, b) => b.score - a.score).slice(0, 3).map(({ name }) => name));
    if (!ours.length || !others.length || (wanted.length && !wanted.includes(league) && wanted.some((one) => /^n/.test(one) && one !== "nation"))) continue;
    const [at, late] = [Number(when.slice(0, 4)), Number(when.slice(5, 7))];
    const starts = day || month ? (league !== "nfl" && at === 2020 && late > 8 ? [2019] : [at - (late < (league === "nfl" ? 7 : 9) ? 1 : 0)]) : league === "nfl" ? [Number(year), Number(year) - 1] : [Number(year), Number(year) - 1];
    // The first team's page, then the other's.
    for (const start of starts) for (const [mine, rivals] of [...ours.map((name) => [name, others]), ...others.map((name) => [name, ours])]) {
      if (reads >= 6) break;
      const label = league === "nfl" ? String(start) : `${start}–${start === 1999 ? "2000" : String(start + 1).slice(2)}`;
      reads += 1;
      const source = await pageOf(`${label} ${mine} season`).catch(() => "");
      if (!source) continue;
      for (const theirs of rivals) {
        const list = readLog(source, { mine, theirs, league, start }).filter(({ date }) => date <= today && (day ? near(date, day) : month ? date >= month[0] && date <= month[1] : date.startsWith(year)));
        const same = day ? list.filter(({ date }) => date === day) : list;
        const chosen = (same.length ? same : list).sort((a, b) => (closest ? gap(b) - gap(a) : a.date.localeCompare(b.date)));
        if (chosen.length) found.push({ ...chosen.at(-1), count: chosen.length, others: chosen.slice(0, -1).slice(-2), sources: ["Wikipedia"] });
      }
      if (found.length && !closest) return found.sort((a, b) => b.date.localeCompare(a.date))[0];
    }
  }
  return found.sort((a, b) => gap(a) - gap(b))[0] ?? null;
}

// A football club's season page lists its matches in boxes: date, two sides, score.
export function readBoxes(source) {
  return source.split(/\{\{\s*football ?box/i).slice(1).map((box) => {
    const field = (name) => clean((box.match(new RegExp(`\\|\\s*${name}\\s*=\\s*([^\\n]*)`, "i"))?.[1] ?? "").replace(/\{\{(?:start date|date)[^}]*?\|(\d{4})\|(\d{1,2})\|(\d{1,2})[^}]*\}\}/gi, (_, y, m, d) => `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`).replace(/\{\{[^}]*\}\}|<ref.*$/g, " ").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/'{2,}|<[^>]+>/g, " ").replace(/\s\|.*$/, ""), 100);
    const words = field("date").match(/(\d{1,2}) ([A-Z][a-z]{2})[a-z]* (\d{4})/) ?? field("date").match(/([A-Z][a-z]{2})[a-z]* (\d{1,2}),? (\d{4})/);
    const said = field("date").match(/\d{4}-\d\d-\d\d/)?.[0] ?? (words ? (/^\d/.test(words[1]) ? `${words[3]}-${String(MONTHS.indexOf(words[2].toLowerCase()) + 1).padStart(2, "0")}-${words[1].padStart(2, "0")}` : `${words[3]}-${String(MONTHS.indexOf(words[1].toLowerCase()) + 1).padStart(2, "0")}-${words[2].padStart(2, "0")}`) : null);
    const score = field("score").match(/(\d{1,2})\s?[–-]\s?(\d{1,2})/);
    const pens = field("penaltyscore").match(/(\d{1,2})\s?[–-]\s?(\d{1,2})/);
    const [home, away] = [field("team1"), field("team2")];
    if (!said || !score || !home || !away) return null;
    const [a, b] = [Number(score[1]), Number(score[2])];
    return { names: [home, away], score: [a, b], home, neutral: false, date: said, league: null, where: "", winner: pens && a === b ? (Number(pens[1]) > Number(pens[2]) ? home : away) : null, note: pens ? ` It went to penalties, and the shoot-out ended ${Math.max(pens[1], pens[2])}-${Math.min(pens[1], pens[2])}.` : /a\.?e\.?t|extra/i.test(field("aet") + field("score")) ? " It was settled in extra time." : "" };
  }).filter(Boolean);
}
async function fromClubs({ teams, day, month, year }) {
  const when = day ?? month?.[0] ?? `${year}-01-01`;
  const start = Number(when.slice(0, 4)) - (Number(when.slice(5, 7)) < 7 ? 1 : 0);
  const label = `${start}–${start === 1999 ? "2000" : String(start + 1).slice(2)}`;
  for (const team of teams) {
    const pages = (await Promise.all([label, when.slice(0, 4)].map((one) => pagesOn(`${one} ${team} season`, 4).catch(() => [])))).flat();
    const page = pages.find(({ title }) => /season$/.test(title) && (title.startsWith(label) || title.startsWith(when.slice(0, 4))) && closeness(team, title.replace(/^[\d–]+\s|\sseason$/g, "").replace(/\./g, "")) >= 1.5);
    if (!page) continue;
    const list = readBoxes(await pageOf(page.title).catch(() => "")).filter(({ names, date }) => teams.every((one) => names.some((name) => closeness(one, name) >= 1.5)) && (day ? near(date, day) : month ? date >= month[0] && date <= month[1] : date.startsWith(year)));
    if (list.length) return { ...list.at(-1), count: list.length, others: list.slice(0, -1).slice(-2), sources: ["Wikipedia"] };
  }
  return null;
}
