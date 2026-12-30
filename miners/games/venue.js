import { plain } from "../../lib/countries.js";
import { factsBox, pagesOn } from "../../lib/results.js";
import { MLB, NBA, NFL, NHL } from "./teams.js";

const ASKS = /\b(?:venue|stadium|arena|ball ?park|where (?:was|did|were|is)|which ground|location|played at)\b/i;
const TEAMS = { NBA: Object.values(NBA), NHL, NFL: Object.values(NFL), MLB };
const BOX = ["arena", "stadium", "ballpark", "current ballpark", "ground", "home field"];

// The home side's ground that season, from the season's page or the team's own.
async function venueOf({ home_team: home, date, answer }) {
  if (!home || !date) return null;
  const league = answer.match(/\bin (?:the )?(NBA|NHL|NFL|MLB)\b/)?.[1];
  const named = plain(home);
  const team = league ? [...new Set(TEAMS[league])].filter((one) => plain(one) === named || plain(one).endsWith(` ${named}`)).at(-1) : null;
  const [year, month] = date.split("-").map(Number);
  const start = league === "MLB" ? year : year - (month < (league === "NFL" ? 7 : 9) ? 1 : 0);
  const season = league === "MLB" || league === "NFL" ? String(start) : `${start}–${start === 1999 ? "2000" : String(start + 1).slice(2)}`;
  const titles = team ? [`${season} ${team} season`, team] : (await pagesOn(`${home} football club`, 3)).filter(({ title, text }) => /\bfootball|soccer|sport/i.test(text.slice(0, 300)) && !/season|women|rivalry|list of|stadium/i.test(title)).map(({ title }) => title).slice(0, 1);
  for (const title of titles) {
    const box = await factsBox(title).catch(() => ({}));
    const place = BOX.map((name) => box[name]).find((one) => /^\p{Lu}[^|{}=]{3,60}$/u.test(one ?? ""));
    if (place) return place.replace(/\s*\(.*$|,.*$|\s*\d{4}.*$/g, "").trim();
  }
  return null;
}

export async function withVenue(out, { game = "", question = "" }) {
  if (!ASKS.test(`${game} ${question}`) || out.home_score == null || /It was played (?:in|at) /.test(out.answer)) return out;
  const place = await venueOf(out).catch(() => null);
  return place ? { ...out, answer: out.answer.replace(/(?= The day before,|$)/, ` The venue was ${place}.`) } : out;
}
