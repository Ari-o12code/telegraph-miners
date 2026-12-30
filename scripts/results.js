// Cut open records of past games into one small file for each team, for the two sports miners.
// Football: openfootball and international_results, both CC0, and engsoccerdata by James Curley for the years before them. NFL: nflverse, CC BY 4.0. NBA to 2015: FiveThirtyEight, CC BY 4.0. Baseball: Retrosheet.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { NBA, NFL } from "../miners/games/teams.js";
import { simple, slug } from "../miners/games/past.js";

const RAW = "https://raw.githubusercontent.com";
const folder = new URL("../miners/games/past/", import.meta.url);
const read = async (url, as = "text") => {
  for (let tries = 0; ; tries += 1) {
    const response = await fetch(url, { headers: { "user-agent": "telegraph-miners/0.1" }, signal: AbortSignal.timeout(120_000) }).catch((error) => ({ ok: false, status: error.message }));
    if (response.ok) return as === "bytes" ? Buffer.from(await response.arrayBuffer()) : response[as]();
    if (tries > 2 || response.status === 404) throw new Error(`${url} answered ${response.status}`);
    await new Promise((resolve) => setTimeout(resolve, 2000 * (tries + 1)));
  }
};
const cells = (line) => (line.includes('"') ? [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(([, quoted, bare]) => quoted ?? bare) : line.split(","));
const tidy = (value) => String(value).replace(/[|;\u0000-\u001f<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

// Every text file in a zip archive.
export function unzip(bytes, as = "latin1") {
  const texts = [];
  let end = bytes.length - 22;
  while (end > 0 && bytes.readUInt32LE(end) !== 0x06054b50) end -= 1;
  let at = bytes.readUInt32LE(end + 16);
  for (let left = bytes.readUInt16LE(end + 10); left > 0; left -= 1) {
    const [method, size, name, extra, note, local] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 20), bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32), bytes.readUInt32LE(at + 42)];
    const from = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const packed = bytes.subarray(from, from + size);
    texts.push([bytes.toString("latin1", at + 46, at + 46 + name), (method === 8 ? inflateRawSync(packed) : packed).toString(as)]);
    at += 46 + name + extra + note;
  }
  return texts;
}

const files = new Map();
const names = new Map();
const add = (group, team, line) => { const key = `${group}-${slug(team, group)}`; (files.get(key) ?? files.set(key, []).get(key)).push(line); (names.get(key) ?? names.set(key, new Set()).get(key)).add(tidy(team)); };
function game(group, { date, event, home, away, a, b, neutral = false, note = "" }) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || ![a, b].every(Number.isInteger) || !home || !away) return;
  const line = [date, tidy(event), tidy(home), tidy(away), a, b, neutral ? "n" : "", tidy(note)].join("|");
  add(group, home, line);
  add(group, away, line);
}

async function nations() {
  const shootouts = new Map((await read(`${RAW}/martj42/international_results/master/shootouts.csv`)).split("\n").slice(1).map(cells).map(([date, home, away, winner]) => [`${date}${home}${away}`, winner]));
  for (const line of (await read(`${RAW}/martj42/international_results/master/results.csv`)).split("\n").slice(1)) {
    const [date, home, away, a, b, event, city, country, neutral] = cells(line);
    const pens = shootouts.get(`${date}${home}${away}`);
    game("nation", { date, event: event ?? "", home, away, a: /^\d+$/.test(a ?? "") ? Number(a) : NaN, b: Number(b), neutral: /true/i.test(neutral ?? ""), note: `${city ?? ""}, ${country ?? ""}${pens ? `;${pens} won the shoot-out` : ""}`.replaceAll(";", "~") });
  }
}
async function clubs() {
  for (const [path, text] of unzip(await read("https://codeload.github.com/openfootball/football.json/zip/refs/heads/master", "bytes"), "utf8")) {
    if (!/\d\/[\w.-]+\.json$/.test(path)) continue;
    const { name = "", matches = [], rounds = [] } = JSON.parse(text);
    for (const match of matches.length ? matches : rounds.flatMap((round) => round.matches ?? [])) {
      const [home, away] = [match.team1, match.team2].map((team) => String(team?.name ?? team ?? "").replace(/\s*\([A-Z]{3}\)$/, ""));
      const [a, b] = match.score?.et ?? match.score?.ft ?? [match.score1, match.score2];
      const pens = match.score?.p;
      game("club", { date: match.date, event: name.replace(/\s\d{4}(?:[/-]\d+)?$/, "").replace(/^(?:English|Italian|German|French|Spanish) (?=Serie|Bundes|Ligue|Premier)/, ""), home, away, a, b, neutral: /final$/i.test(match.round ?? "") && /champions league|cup/i.test(name), note: [match.score?.et ? "after extra time" : "", pens ? `${pens[0] > pens[1] ? home : away} won the shoot-out ${Math.max(...pens)}-${Math.min(...pens)}` : ""].filter(Boolean).join("~") });
    }
  }
}
const ENGLISH = (tier, season) => (season < 1992 ? ["English First Division", "English Second Division", "English Third Division", "English Fourth Division"] : season < 2004 ? ["Premier League", "English First Division", "English Second Division", "English Third Division"] : ["Premier League", "English Championship", "English League One", "English League Two"])[tier - 1];
// File, competition, and the first season that the other football records hold.
const HISTORY = [["england", null, 2010], ["facup", "FA Cup", 9999], ["leaguecup", "EFL Cup", 9999], ["champs", "European Cup", 2011], ["spain", "La Liga", 2012], ["germany", "Bundesliga", 2010], ["italy", "Serie A", 2013], ["france", "Ligue 1", 2014], ["holland", "Eredivisie", 2018], ["belgium", "Belgian First Division", 2018], ["portugal", "Primeira Liga", 2018], ["turkey", "Süper Lig", 2018], ["greece", "Greek Super League", 2018], ["scotland", "Scottish top division", 2018], ["mls", "Major League Soccer", 9999], ["safrica", "South African Premier Division", 9999]];
const SHORT = { "Sp Lisbon": "Sporting CP", "Sp Braga": "SC Braga", Guimaraes: "Vitoria Guimaraes", "Man United": "Manchester United", "Man City": "Manchester City" };
async function history() {
  for (const [file, league, until] of HISTORY) {
    const [head, ...rows] = (await read(`${RAW}/jalapic/engsoccerdata/master/data-raw/${file}.csv`)).split(/\r?\n/).map(cells);
    const of = (row, name) => row[head.indexOf(name)] ?? "NA";
    for (const row of rows) {
      const season = Number(of(row, "Season"));
      if (!season || season >= until) continue;
      const [home, away] = [of(row, "home"), of(row, "visitor")].map((name) => SHORT[name] ?? name);
      const late = file === "champs" ? [of(row, "aethgoal"), of(row, "aetvgoal")] : [of(row, "hgoalaet"), of(row, "vgoalaet")];
      const [a, b] = file === "champs" && late.every((one) => /^\d+$/.test(one)) ? late.map(Number) : [Number.parseInt(of(row, "hgoal"), 10), Number.parseInt(of(row, "vgoal"), 10)];
      const pens = [`${of(row, "hp")}-${of(row, "vp")}`, `${of(row, "hpen")}-${of(row, "vpen")}`, of(row, "pens")].map((one) => one.match(/^(\d+)-(\d+)$/)).find(Boolean);
      const tier = Number(of(row, "tier"));
      const event = file === "england" ? ENGLISH(tier, season) : file === "champs" && season >= 1992 ? "UEFA Champions League" : file === "germany" && tier === 2 ? "Deutsche 2. Bundesliga" : league;
      const round = of(row, "round");
      game("club", { date: of(row, "Date"), event: /^(?:final|f)$/i.test(round) ? `${event} final` : event, home, away, a, b, neutral: /yes/i.test(of(row, "neutral")) || /^final$/i.test(round), note: [/^(?:1|yes|true)$/i.test(of(row, "aet")) || (file === "champs" && late.every((one) => /^\d+$/.test(one))) ? "after extra time" : "", pens ? `${Number(pens[1]) > Number(pens[2]) ? home : away} won the shoot-out ${Math.max(pens[1], pens[2])}-${Math.min(pens[1], pens[2])}` : ""].filter(Boolean).join("~") });
    }
  }
}
async function gridiron() {
  const [head, ...rows] = (await read(`${RAW}/nflverse/nfldata/master/data/games.csv`)).split("\n").map(cells);
  const at = (row, name) => row[head.indexOf(name)];
  const kinds = { WC: "NFL wild card", DIV: "NFL divisional round", CON: "NFL conference championship", SB: "Super Bowl" };
  for (const row of rows) game("nfl", { date: at(row, "gameday") ?? "", event: kinds[at(row, "game_type")] ?? "NFL", home: NFL[at(row, "home_team")], away: NFL[at(row, "away_team")], a: /^\d+$/.test(at(row, "home_score") ?? "") ? Number(at(row, "home_score")) : NaN, b: Number(at(row, "away_score")), neutral: at(row, "location") === "Neutral", note: at(row, "overtime") === "1" ? "after overtime" : "" });
}
async function hoops() {
  for (const line of (await read(`${RAW}/fivethirtyeight/data/master/nba-elo/nbaallelo.csv`)).split("\n").slice(1)) {
    const row = cells(line);
    if (row[3] !== "0" || row[2] !== "NBA") continue;
    const [month, day, year] = row[5].split("/");
    const here = row[19] !== "A";
    const [mine, theirs] = [[NBA[row[8]], Number(row[10])], [NBA[row[14]], Number(row[16])]];
    const [home, away] = here ? [mine, theirs] : [theirs, mine];
    game("nba", { date: `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`, event: row[7] === "1" ? "NBA playoffs" : "NBA", home: home[0], away: away[0], a: home[1], b: away[1], neutral: row[19] === "N" });
  }
}
async function baseball() {
  const teams = new Map((await read("https://www.retrosheet.org/TEAMABR.TXT")).split(/\r?\n/).map(cells).filter(([code]) => /^\w{3}$/.test(code ?? "")).map(([code, , city, nick]) => [code, `${city} ${nick}`]));
  // The list gives each club its first name, so later names go by season.
  const later = { CLE: [2022, "Cleveland Guardians"], ANA: [2005, "Los Angeles Angels"], TBA: [2008, "Tampa Bay Rays"], ATH: [2025, "Athletics"], OAK: [2025, "Athletics"] };
  const named = (code, date) => (later[code] && Number(date.slice(0, 4)) >= later[code][0] ? later[code][1] : teams.get(code));
  const kinds = { glws: "World Series", gllc: "league championship series", gldv: "division series", glwc: "wild card" };
  for (const part of ["gl1871_2026", "glws", "gllc", "gldv", "glwc"]) for (const [file, text] of unzip(await read(`https://www.retrosheet.org/gamelogs/${part}.zip`, "bytes"))) {
    if (part.startsWith("gl1") && !/gl\d{4}\.txt$/i.test(file)) continue;
    for (const line of text.split(/\r?\n/)) {
      const row = cells(line.slice(0, 160));
      if (row.length < 11) continue;
      game("mlb", { date: row[0].replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3"), event: kinds[part] ?? "MLB", home: named(row[6], row[0]), away: named(row[3], row[0]), a: Number.parseInt(row[10], 10), b: Number.parseInt(row[9], 10), note: row[1] === "1" ? "first game of two" : row[1] === "2" ? "second game of two" : "" });
    }
  }
}

if (process.argv[1]?.endsWith("results.js")) {
  await Promise.all([nations(), clubs(), history(), gridiron(), hoops(), baseball()]);
  const least = { nation: 45_000, club: 350_000, nfl: 6000, nba: 55_000, mlb: 200_000 };
  for (const [group, wanted] of Object.entries(least)) {
    const lines = [...files].filter(([key]) => key.startsWith(`${group}-`)).reduce((sum, [, list]) => sum + list.length, 0) / 2;
    console.log(group, lines);
    if (lines < wanted) throw new Error(`only ${lines} ${group} games were read`);
  }
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  // A long file is split by decade, so that one read stays small.
  for (const [key, list] of files) {
    const decades = new Map();
    for (const line of [...new Set(list)].sort()) { const decade = line.slice(0, 3); decades.set(decade, `${decades.get(decade) ?? ""}${line}\n`); }
    for (const [decade, text] of decades) writeFileSync(new URL(`${key}.${decade}.txt`, folder), text);
  }
  writeFileSync(new URL("index.txt", folder), [...names].map(([key, said]) => `${key}|${[...said].join(";")}|${[...new Set(files.get(key).map((line) => line.slice(0, 3)))].sort().join(",")}|${[...new Set([...said].map(simple))].join(" ")}`).sort().join("\n"));
  console.log(`${files.size} teams`);
}
