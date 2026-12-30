import { badInput, notFound } from "../../lib/errors.js";
import { addDays, findDates, findMonth, latestYear } from "../../lib/dates.js";
import { nearGame, pastDay, pastGame } from "./past.js";
import { factsBox, gamesBetween, has, pagesOn, plain, readMarket, searchEvents } from "../../lib/results.js";

// In these leagues the second team named is the one at home.
const AWAY_FIRST = /^(?:nba|nfl|nhl|mlb|cfb|cbb|cwbb|wnba|ncaab|ncaaf|mls_us)$/;
const LEAGUES = { nba: "NBA", nfl: "NFL", nhl: "NHL", mlb: "MLB", wnba: "WNBA", cfb: "college football", cbb: "college basketball", cwbb: "women's college basketball", epl: "Premier League", lal: "La Liga", bun: "Bundesliga", sea: "Serie A", fl1: "Ligue 1", ucl: "Champions League", uel: "Europa League", mls: "MLS", efa: "FA Cup", acn: "Africa Cup of Nations", fifwc: "World Cup" };
const MLB = /\b(?:mlb|baseball|dodgers|yankees|mets|red sox|white sox|cubs|braves|phillies|padres|blue jays|orioles|astros|mariners|tigers|guardians|royals|twins|brewers|reds|pirates|nationals|marlins|diamondbacks|rockies|athletics|angels|rays)\b/i;
const MONTHS = "January February March April May June July August September October November December".split(" ");
export const longDay = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;
export const EXTRA = /more markets|exact margin|exact score|total corners|halftime|player props|first half|spread|anytime|announcers|parlay|series|dailies|to advance|o\/u|\bprops\b/i;
const FINAL = /\bsuper bowl\b|\b(?:final|finals|grand final|cup final|playoff final)\b/i;

const NAME = "((?:the )?[\\p{Lu}\\d][\\p{L}\\d.'&-]*(?:[ -](?:(?:de|of|and|&|la|der|do|da|fc|cf)\\s+)?[\\p{Lu}\\d][\\p{L}\\d.'&-]*){0,4})";
const PAIRS = [
  new RegExp(`${NAME}\\s+(?:vs?\\.?|versus|VS|V|@|x)\\s+${NAME}`, "u"),
  new RegExp(`\\bbetween\\s+${NAME}\\s+and\\s+${NAME}`, "u"),
  new RegExp(`${NAME}\\s+(?:game|match|matchup|fixture)?\\s*(?:against|with|at|to)\\s+${NAME}`, "u"),
  new RegExp(`${NAME}\\s+(?:\\w+\\s){0,3}?(?:beat|beaten by|defeat(?:ed)?|lose to|lost to|play(?:ed)?|win against|won against|drew with|draw with|edge(?:d)?|thrash(?:ed)?|top(?:ped)?)\\s+${NAME}`, "u"),
  new RegExp(`${NAME}\\s+and\\s+${NAME}`, "u"),
];
// Dates and scores beside a name are not part of it.
const bare = (text) => text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, " , ").replace(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.? \d{1,2}(?:st|nd|rd|th)?(?:,? \d{4})?\b/g, " , ").replace(/\b\d{1,3}\s?[-–]\s?\d{1,3}\b/g, " , ");
const LEAD = /^(?:the|did|do|does|who|what|was|were|is|when|how|has|have|verify|confirm|final|score|result|nba|nfl|nhl|mlb|epl|premier league|game \d|week \d+|in|on|of|for)\s+/i;
const TAIL = /\s+(?:game|match|on|in|final|score|result|nba|nfl|nhl|mlb|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|christmas|day|\d{1,4})$/i;
const trim = (name) => { let text = name.replace(/['’]s?$/, "").trim(); for (let i = 0; i < 6; i += 1) { const next = text.replace(LEAD, "").replace(TAIL, "").replace(/[.,]+$/, "").trim(); if (!next || next === text) break; text = next; } return text; };
// "X (home) vs Y (away)", "X at home to Y", "X hosted Y" and "Y away to X" all name the same two sides.
const VERSUS = /\s+(?:(?:were |are |playing )?(?:at )?home (?:to|against|with|vs?\.?)|(?:played |play )?(?:at )?home,? (?:to|against)|hosts?|hosted|hosting|welcomed?|entertained?|visit(?:s|ed|ing)?|(?:were |are |playing )?away (?:to|at|against)|travell?ed to|went to|'s? home game (?:with|against|vs?\.?)|home game (?:with|against|vs?\.?))\s+(?:the )?(?=[\p{Lu}\d])/gu;
const plainer = (text) => text.replace(/\s*[([](?:the )?(?:home|away|hosts?|visitors?|visiting|road|h|a)(?: (?:side|team))?[)\]]/gi, "").replace(VERSUS, " vs ").replace(/^(?!.*\s(?:vs?\.?|versus|@|at)\s)(\p{Lu}[^:?\n]*?)\s[-–]\s(?=(?:the )?\p{Lu}[\p{L}])/iu, "$1 vs ");
export function teamsIn(...sources) {
  const texts = sources.map((one) => plainer(one ?? ""));
  for (const text of texts) for (const pattern of PAIRS) {
    const match = bare(text).replace(/\bvs\b\.?/gi, "vs").match(pattern);
    if (!match) continue;
    const pair = [trim(match[1]), trim(match[2])];
    if (pair.every((one) => one.length > 1 && !/^(?:January|February|March|April|May|June|July|August|September|October|November|December|Who|What)$/.test(one)) && plain(pair[0]) !== plain(pair[1])) return pair;
  }
  return null;
}
const CLUB = /\b(?:FC|CF|AFC|SC|AC|Club|CD|SSC|AS|RC|WFC|LFC|United States|National)\b/g;
const TWO = /\b(?:Trail Blazers|Red Sox|White Sox|Blue Jays|Maple Leafs|Golden Knights|Blue Jackets|Red Wings)$/i;
export const short = (name) => { const bare = name.replace(CLUB, " ").replace(/\s+/g, " ").trim() || name; const two = bare.match(TWO); return two ? two[0] : bare; };
const tail = (name) => (TWO.test(name) ? short(name) : short(name).split(" ").at(-1));
// Teams that go by a nickname in the records, found from the city alone.
const CITY = { washington: ["commanders", "wizards"], dallas: ["cowboys", "mavericks"], philadelphia: ["eagles", "76ers"], "green bay": ["packers"], "kansas city": ["chiefs"], chicago: ["bears", "bulls"], detroit: ["lions", "pistons"], minnesota: ["vikings", "timberwolves"], "tampa bay": ["buccaneers"], "new orleans": ["saints", "pelicans"], atlanta: ["falcons", "hawks"], carolina: ["panthers"], charlotte: ["hornets"], arizona: ["cardinals"], phoenix: ["suns"], seattle: ["seahawks"], "san francisco": ["49ers"], "golden state": ["warriors"], denver: ["broncos", "nuggets"], "las vegas": ["raiders"], buffalo: ["bills"], miami: ["dolphins", "heat"], "new england": ["patriots"], boston: ["celtics"], pittsburgh: ["steelers"], baltimore: ["ravens"], cleveland: ["browns", "cavaliers"], cincinnati: ["bengals"], houston: ["texans", "rockets"], indianapolis: ["colts"], indiana: ["pacers"], jacksonville: ["jaguars"], tennessee: ["titans"], milwaukee: ["bucks"], toronto: ["raptors"], brooklyn: ["nets"], orlando: ["magic"], memphis: ["grizzlies"], "san antonio": ["spurs"], "oklahoma city": ["thunder"], utah: ["jazz"], portland: ["trail blazers"], sacramento: ["kings"] };
const nicknames = (name) => CITY[plain(name)] ?? [];
// A team fits by its whole name, or by the nickname at the end of it.
const ALIAS = { munich: "munchen", psg: "paris saint-germain", "man utd": "manchester united", "man united": "manchester united", "man city": "manchester city", wolves: "wolverhampton", "inter milan": "internazionale", inter: "internazionale", usa: "united states", "tottenham": "tottenham hotspur", "spurs fc": "tottenham hotspur", "sporting lisbon": "sporting cp", "ny": "new york", "atletico madrid": "atletico de madrid", "athletic bilbao": "athletic club" };
const aliased = (name) => plain(name).replace(/\b(?:atletico madrid|athletic bilbao|man utd|man united|man city|inter milan|sporting lisbon|munich|psg|wolves|inter|usa)\b/g, (one) => plain(ALIAS[one]));
export const fits = (title, name) => nicknames(name).some((one) => has(title, one)) || has(title, short(name)) || has(title, aliased(short(name))) || (short(name).includes(" ") && !/^(?:city|united|town|county|state|rovers|madrid|milan|london|york|jersey|louis|women|hotspur)$/i.test(tail(name)) && tail(name).length > 3 && has(title, tail(name)));
// A bare nickname means the professional team, unless a college is asked for.
export const proOnly = (list, text, name = "") => {
  if (/\b(?:college|ncaa|university|state|cfb|cbb|march madness)\b/i.test(text) || plain(name).split(" ").length > 2) return list;
  const pro = list.filter((one) => !/^(?:cfb|cbb|cwbb|ncaa|ahl|gleague|dleague|echl)/.test(one.league ?? one.slug ?? ""));
  return pro.length ? pro : list;
};
export const sides = (title) => title.replace(/^[^:]{2,40}:\s*/, "").replace(/^[^–]{3,40}\s–\s/, "").replace(/\?\s*$/, "").replace(/\s*-\s*[^-]*$/, (part) => (EXTRA.test(part) ? "" : part)).split(/\s+vs\.?\s+/i).map((one) => one.trim());

function told(game, { teams, question, note = "" }) {
  const [first, second] = game.names;
  const [a, b] = game.score;
  const winner = a === b ? game.winner ?? null : a > b ? first : second;
  const loser = winner === first ? second : first;
  const [high, low] = a > b ? [a, b] : [b, a];
  const where = game.where ? ` ${game.where}` : game.league ? ` in ${/^(?:MLB|La Liga|Serie A|Ligue 1|MLS|college|women's)/.test(game.league) ? "" : "the "}${game.league}` : "";
  const day = game.date ? ` on ${longDay(game.date)}` : "";
  const line = winner ? (a === b ? `${winner} beat ${loser} after a ${a}-${b} draw${day}${where}.` : `${winner} beat ${loser} ${high}-${low}${day}${where}.`) : `${first} and ${second} drew ${a}-${b}${day}${where}.`;
  const out = { winner: winner ?? "draw", home_team: game.home, away_team: game.home === first ? second : first, home_score: game.home === first ? a : b, away_score: game.home === first ? b : a, date: game.date ?? null };
  const count = /\b(?:how many|total|combined)\b[^?]*\b(points|goals|runs)\b/i.exec(question)?.[1].toLowerCase();
  const scorer = /\bhow many (?:points|goals|runs) did (?:the )?(.{2,40}?) score\b/i.exec(question)?.[1];
  const scored = scorer ? [first, second].find((one) => fits(one, scorer) || fits(scorer, one)) : null;
  const margin = /\b(?:margin|by how (?:many|much))\b/i.test(question) && a !== b;
  const sum = scored ? `${scored} scored ${scored === first ? a : b}. ` : margin ? `The margin was ${high - low}. ` : count && !/\bdid\b[^?]*\bscore\b/i.test(question) ? `There were ${a + b} ${count} in all. ` : "";
  return { ...out, answer: `${sum}${verdict({ question, teams, winner, loser, first, second, a, b, game })}${line}${game.home && !game.neutral ? ` ${game.home} ${/s$/.test(game.home) ? "were" : "was"} the home side.` : ""}${note}` };
}

// A yes or no first, when the question asks for one.
function verdict({ question, teams, winner, a, b, game = {} }) {
  const asked = question.split(/(?<=[.!?])\s+/).filter((part) => /\?/.test(part)).at(-1) ?? question;
  const claim = /^\W*(?:please )?(?:verify|confirm|check (?:that|if|whether)|true or false|is it true|fact[- ]?check)\b|\b(?:right|correct|true)\s*\?/i.test(question);
  if (!claim && !/^\W*(?:did|do|does|was|were|is|has|have|can)\b/i.test(asked)) return "";
  const text = claim ? question : asked;
  const scores = text.match(/\b(\d{1,3})\s?(?:-|–|to)\s?(\d{1,3})\b(?!\s?-\s?\d)/);
  const total = text.match(/\b(over|under|more than|fewer than|less than|at least)\s+(\d+(?:\.\d+)?)\s*(?:total\s+)?(?:points|goals|runs)/i);
  let right = null;
  if (/\bpenalt(?:y|ies)\b|\bshoot-?out\b/i.test(text) && game.note !== undefined) return /shoot-out/.test(game.note) ? "Yes. " : "No. ";
  if (/\b(?:extra time|overtime)\b/i.test(text) && game.note !== undefined) return /extra time|shoot-out/.test(game.note) ? "Yes. " : "No. ";
  if (total) { const sum = a + b; const bar = Number(total[2]); right = /over|more/i.test(total[1]) ? sum > bar : /least/i.test(total[1]) ? sum >= bar : sum < bar; }
  else if (/\b(?:draw|drew|tie|tied)\b/i.test(text)) right = a === b;
  else if (teams) {
    const lost = /\b(?:lose|lost|beaten by|losing|defeated by)\b/i.test(text);
    const [x, y] = teams;
    const single = text.match(/\b(?:did|was|were|do|does|have|has)\s+(?:the )?(.{2,40}?)\s+(?:win|won|beat|defeat|lose|lost|beaten|the winner)/i)?.[1];
    const at = [x, y].map((one) => text.search(new RegExp(`\\b${tail(one).replace(/[^\p{L}\d]/gu, ".")}`, "iu")));
    const subject = single ? (fits(single, y) && !fits(single, x) ? y : fits(single, x) ? x : null) : at[1] >= 0 && (at[0] < 0 || at[1] < at[0]) ? y : x;
    if (/\b(?:win|won|beat|beats|defeat\w*|lose|lost|losing|beaten|winner|victory|edged|topped|thrashed)\b/i.test(text) && subject) right = winner ? fits(winner, subject) !== lost : false;
  }
  if (scores && game.scoreless && right !== false) return "";
  if (right !== false && scores) { const [x, y] = [Number(scores[1]), Number(scores[2])]; const same = (x === a && y === b) || (x === b && y === a); right = same && right !== false; }
  return right === null ? "" : right ? "Yes. " : "No. ";
}

export const pickDay = (games, day) => games.filter(({ date }) => date && Math.abs(Date.parse(date) - Date.parse(day)) <= 86_400_000).sort((a, b) => Math.abs(Date.parse(a.date) - Date.parse(day)) - Math.abs(Date.parse(b.date) - Date.parse(day)));

export function fromMarket(market) {
  const names = sides(market.title);
  const score = market.score?.match(/^\s*(\d{1,3})\s*-\s*(\d{1,3})\s*$/)?.slice(1).map(Number);
  if (names.length !== 2) return null;
  const league = market.league;
  const won = market.outcomes.findIndex((_, at) => market.prices[at] > 0.99);
  const winner = market.outcomes[won] && !/^(?:yes|no)$/i.test(market.outcomes[won]) ? names.find((one) => has(one, market.outcomes[won]) || has(market.outcomes[won], one)) ?? market.outcomes[won] : null;
  return { names, score, sets: score ? null : market.score, winner, date: market.date || null, league: LEAGUES[league] ?? null, home: /^(?:fifwc|ufc|boxing|atp|wta|val|cs2|lol|dota2)$/.test(league) || (!score && !AWAY_FIRST.test(league)) ? null : AWAY_FIRST.test(league) ? names[1] : names[0], neutral: /^(?:acn|fifwc|afcon|euro|copa|conc)/.test(league ?? ""), closed: market.closed, start: market.start };
}

const roman = (value) => { let left = value; let out = ""; for (const [sign, size] of [["L", 50], ["XL", 40], ["X", 10], ["IX", 9], ["V", 5], ["IV", 4], ["I", 1]]) while (left >= size) { out += sign; left -= size; } return out; };
const quarters = (box, side) => { const parts = Object.entries(box).filter(([key]) => new RegExp(`^${side}[_ ](?:qtr[1-9]|ot[0-9]*)$`).test(key)).map(([, value]) => Number(value.match(/\d+/)?.[0])); return parts.length >= 4 && parts.every(Number.isFinite) ? String(parts.reduce((sum, one) => sum + one, 0)) : undefined; };
async function named(text, question, teams) {
  // Finals have a page of their own, with both sides and the score at its top.
  const year = text.match(/\b(?:19|20)\d{2}\b/)?.[0];
  const words = text.replace(/\b(?:who|won|win|what|was|is|the|final score|score|result|of|in|did|beat|winner|game|match|and|by|how|many|points|goals|verify|confirm|that|date|home|away|team|teams|were|on|to|at)\b/gi, " ").replace(/[^\p{L}\p{N} '-]/gu, " ").replace(/\s+/g, " ").trim();
  const pages = await pagesOn(/super bowl/i.test(text) ? words : `${words} ${/final/i.test(words) ? "" : "final"}`, 4);
  // Club names pull in club pages, so the final is also looked up without them.
  const less = teams ? words.split(" ").filter((word) => !teams.some((one) => has(one, word)) && !/^(?:vs?|versus|\d+[-–]\d+)$/i.test(word)).join(" ") : "";
  if (less) pages.unshift(...await pagesOn(`${less} final`, 3).catch(() => []));
  const bowl = text.match(/\bsuper bowl\s+([LXVI]+|\d{1,2})\b/i)?.[1];
  if (bowl) pages.unshift({ title: `Super Bowl ${/^\d+$/.test(bowl) ? roman(Number(bowl)) : bowl.toUpperCase()}`, text: "", item: null });
  else if (year && /\bsuper bowl\b/i.test(text)) pages.unshift({ title: `Super Bowl ${roman(Number(year) - (/\bseason\b/i.test(text) ? 1965 : 1966))}`, text: "", item: null });
  // Every word that names the final has to be on the page's title or in its opening.
  const needed = words.split(" ").filter((word) => word.length > 2 && !teams?.some((one) => has(one, word) || has(word, one)) && !/^\d+[-–]\d+$/.test(word) && !/^(?:correct|right|true|false|check|claim|please|long|after|went|between|against|date|played|lost|lose)$/i.test(word) && !/^\d+$/.test(word) && !/^(?:final|finals|penalt\w*|decided|extra|time|between|points?|scored?)$/i.test(word));
  const whole = ({ title, text: opening }) => needed.every((word) => has(title, word)) || (needed.length > 0 && needed.every((word) => has(`${title} ${opening.slice(0, 500)}`, word)) && needed.filter((word) => has(title, word)).length * 2 >= needed.length);
  if (/\beuro\b/i.test(text) && year) pages.unshift({ title: `UEFA Euro ${year} final`, text: "", item: null });
  const good = pages.filter(({ title, text: opening }) => FINAL.test(title) && (/super bowl|uefa euro/i.test(title) || whole({ title, text: opening })) && (!year || title.includes(year) || /super bowl/i.test(title)) && !/halftime|statistics|list of|broadcast|squad/i.test(title));
  for (const page of good.slice(0, 2)) {
    const box = await factsBox(page.title);
    const [first, second] = [box.home ?? box.home_name ?? box["home team"] ?? box.team1, box.visitor ?? box.visitor_name ?? box["visitor team"] ?? box.away ?? box.team2];
    const [a, b] = [box.home_total ?? box["home total"] ?? box.home_score ?? quarters(box, "home") ?? box.team1score, box.visitor_total ?? box["visitor total"] ?? box.visitor_score ?? quarters(box, "visitor") ?? box.team2score].map((value) => (/^\s*\d{1,3}\b/.test(value ?? "") ? Number(value.match(/\d+/)[0]) : null));
    if (!first || !second || a === null || b === null) continue;
    const said = box.details?.match(/([\p{L} .]+?) won (\d+)\s?[–-]\s?(\d+) on penalties/u);
    const pens = said ? [0, said[2], said[3]] : [box.penaltyscore, box["penalties"]].find(Boolean)?.match(/(\d+)\s?[–-]\s?(\d+)/);
    const date = box.date?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? findDates(`${box.date ?? ""} ${page.text}`, () => Number(year ?? 0)).dates[0] ?? null;
    const winner = said ? [first, second].find((one) => said[1].includes(one)) ?? null : a === b && pens ? (Number(pens[1]) > Number(pens[2]) ? first : second) : null;
    return { names: [first, second], score: [a, b], winner, date, league: null, home: first, neutral: true, note: pens ? ` It went to penalties, and the shoot-out ended ${Math.max(pens[1], pens[2])}-${Math.min(pens[1], pens[2])}.` : /after extra time/i.test(box.details ?? "") ? " It was settled in extra time." : "", title: page.title, text: page.text };
  }
  const page = good[0];
  return page ? { page } : null;
}

export async function gameResult({ game = "", question = "" }, env, now = new Date()) {
  const text = [question, game && !question.includes(game) ? game : ""].filter(Boolean).join("\n");
  if (!/\p{L}{2}/u.test(text)) throw badInput("Name the two teams and the date, such as Lakers vs Celtics on December 25, 2026.");
  const today = now.toISOString().slice(0, 10);
  const { dates } = findDates(text.replace(/\byesterday\b/i, addDays(today, -1)).replace(/\b(?:today|tonight)\b/i, today).replace(/\blast night\b/i, addDays(today, -1)), latestYear(today));
  const day = dates[0] ?? null;
  const month = day ? null : findMonth(text);
  const year = text.match(/\b(?:19|20)\d{2}\b/)?.[0] ?? null;
  let teams = teamsIn(game, question);
  // A finals series named by year alone: its two teams are on its page.
  const seriesName = text.match(/\b(NBA Finals|Stanley Cup Finals?|World Series|WNBA Finals)\b/i)?.[1];
  if (!teams && seriesName && year) {
    const box = await factsBox(`${year} ${/stanley/i.test(seriesName) ? "Stanley Cup Final" : seriesName}`).catch(() => ({}));
    const pair = [box.team1 ?? box.champion, box.team2 ?? box["runner-up"] ?? box.runnerup ?? box.runner_up];
    if (pair.every(Boolean)) teams = pair.map((name) => name.replace(/\s*\(\d+\)$/, ""));
  }

  // Older games come from the open records and the season pages.
  const recent = addDays(today, -400);
  const older = async () => {
    const asked = { teams, text, day, month, year, today };
    const past = teams ? await pastGame(asked, env?.PAST).catch(() => null) : day ? await pastDay(asked, env?.PAST).catch(() => null) : null;
    if (!past) return null;
    // One game can stand in two records.
    const card = (one) => one.names.map((name, at) => `${name.replace(/\b(?:A?FC|CF|SC)\b/g, "").trim()} ${one.score[at]}`).sort().join();
    if (day) past.others = past.others.filter((one) => card(one) !== card(past));
    const many = !day && past.count > 1 ? ` That is the latest of ${past.count} meetings ${month ? "that month" : year ? `in ${year}` : "I have on record"}. Before it: ${past.others.reverse().map((one) => `${one.names[0]} ${one.score[0]}, ${one.names[1]} ${one.score[1]} on ${longDay(one.date)}`).join("; ")}.` : day && past.date !== day ? ` The records give that date, not ${longDay(day)}.` : day && past.others.length ? ` They also met earlier that day: ${past.others.map((one) => `${one.names[0]} ${one.score[0]}, ${one.names[1]} ${one.score[1]}`).join("; ")}.` : past.eve ? ` The day before, the score was ${past.eve.names[0]} ${past.eve.score[0]}, ${past.eve.names[1]} ${past.eve.score[1]}.` : "";
    return { ...told(past, { teams: teams ?? past.names, question, note: `${past.note}${many}` }), sources: past.sources };
  };
  const old = (day && day < recent) || (year && Number(year) < Number(recent.slice(0, 4)));
  const early = old && (day || !teams) ? await older() : null;
  if (early) return early;

  const final = FINAL.test(text.replace(/\bfinal (?:scores?|results?|points|goals|runs|totals?|tally|count|whistle)\b/gi, "")) && !/\bsemi-?finals?\b|\bquarter-?finals?\b|\bgame \d\b/i.test(text) ? await named(text, question, teams).catch(() => null) : null;
  if (final?.score && (!day || !final.date || Math.abs(Date.parse(final.date) - Date.parse(day)) <= 86_400_000) && (!teams || teams.every((one) => final.names.some((name) => fits(name, one) || fits(one, name))))) return { ...told(final, { teams: teams ?? final.names, question, note: `${final.note} That was ${/^super bowl/i.test(final.title) ? "" : "the "}${final.title}.` }), sources: ["Wikipedia"] };

  const before = old && !day && teams ? await older() : null;
  if (before) return before;
  // A final between two clubs, named by its date alone.
  if (old && day && teams) {
    const cup = await named(`${teams.join(' ')} ${day.slice(0, 4)} final`, question, teams).catch(() => null);
    if (cup?.score && cup.date === day && teams.every((one) => cup.names.some((name) => fits(name, one) || fits(one, name)))) return { ...told(cup, { teams, question, note: `${cup.note} That was the ${cup.title}.` }), sources: ["Wikipedia"] };
  }

  let games = [];
  if (teams) {
    // A city alone is looked up by the nicknames of its teams.
    const [ways, others] = teams.map((one) => (nicknames(one).length ? nicknames(one) : [tail(one)]));
    const queries = [...new Set([...(teams.some((one) => nicknames(one).length) ? ways.flatMap((one) => others.map((two) => `${one} vs. ${two}`)).slice(0, 4) : []), ...(teams.some((one) => aliased(short(one)) !== plain(short(one))) ? [`${aliased(short(teams[0]))} vs. ${aliased(short(teams[1]))}`] : []), `${short(teams[0])} ${short(teams[1])}`, `${short(teams[0])} vs. ${short(teams[1])}`, `${tail(teams[0])} vs. ${tail(teams[1])}`])];
    const found = (await Promise.all(queries.map((words) => searchEvents(words, 20).catch(() => [])))).flat();
    const seen = new Set();
    games = found.filter(({ title, slug }) => { if (seen.has(slug) || EXTRA.test(title) || /summer league/i.test(title) || !/\bvs\.?\s/i.test(title) || !teams.every((one) => fits(title, one))) return false; seen.add(slug); return true; }).map((event) => ({ ...event, date: event.slug.match(/(\d{4}-\d{2}-\d{2})/)?.[1] ?? event.ends }));
  }
  games = proOnly(games, text);
  // Women's sides, youth sides and the clubs' basketball teams count only when asked for.
  const women = /\bwom[ae]n|\bfemenino\b|\bwsl\b|\(w\)/i.test(text);
  const court = /basketball|euroleague|\bacb\b/i.test(text);
  games = games.filter(({ title, slug }) => /femenin|\(w\)|women|\bwfc\b|\blfc\b|^uwcl|^wsl/i.test(`${title} ${slug}`) === women && (court || !/^(?:euroleague|bk)/.test(slug)) && (/\bu-?(?:19|20|21|23)\b|youth/i.test(text) || !/\bu(?:19|20|21|23)\b|under-\d\d/i.test(title)));
  // The words that name a tournament pick between meetings of the same two.
  const other = [...new Set(plain(text).split(" "))].filter((word) => word.length > 3 && !/^(?:what|when|which|final|score|result|game|match|between|that|with|last|beat|play\w*|win\w*|team\w*|many|goals|points|were|scored|verify|confirm|latest|recent|most|january|february|march|april|june|july|august|september|october|november|december|\d+)$/.test(word) && !teams?.some((one) => has(one, word)));
  const closest = Math.max(0, ...games.map(({ title }) => other.filter((word) => has(title, word)).length));
  if (closest) games = games.filter(({ title }) => other.filter((word) => has(title, word)).length === closest);
  // "Game 5" of a finals series: the latest run of meetings, counted from the first.
  const nth = Number(text.match(/\bgame (\d)\b/i)?.[1] ?? 0);
  if (nth && year && !day && teams) {
    const [from, to, tag] = /world series/i.test(text) ? ["10-20", "11-05", "100381"] : /stanley/i.test(text) ? ["05-30", "06-30", "899"] : ["05-31", "06-28", "745"];
    const series = (await gamesBetween(`${year}-${from}`, `${year}-${to}`, tag).catch(() => [])).filter(({ title, score }) => score && teams.every((one) => fits(title, one))).sort((x, y) => x.date.localeCompare(y.date));
    if (series.length && nth > series.length) return { winner: null, home_team: null, away_team: null, home_score: null, away_score: null, date: null, sources: ["Polymarket public results"], answer: `There was no Game ${nth}. That series between ${teams.join(" and ")} ended after ${series.length} games, the last on ${longDay(series.at(-1).date)}.` };
    if (series[nth - 1]) games = [{ ...series[nth - 1], markets: [{ slug: series[nth - 1].slug }] }];
  }
  const wide = day ? pickDay(games, day) : month ? games.filter(({ date }) => date >= month[0] && date <= month[1]) : year ? games.filter(({ date }) => date.startsWith(year)) : games;
  let chosen = [...wide].sort((a, b) => (day ? 0 : b.date.localeCompare(a.date))).find(({ closed }) => closed) ?? null;
  let market = chosen ? await readMarket(chosen.markets[0]?.slug ?? chosen.slug).catch(() => null) : null;
  if (market && !market.score && chosen.markets[0]?.slug !== chosen.slug) market = (await readMarket(chosen.slug).catch(() => null)) ?? market;

  // One team and a day: look through that day's games.
  if (!market && day && day <= today) {
    // Baseball games close days late and fall outside a busy day's list, so they are asked for by themselves.
    const mlb = MLB.test(text);
    const all = await gamesBetween(addDays(day, -1), addDays(day, mlb ? 9 : 1), mlb ? "100381" : undefined).catch(() => []);
    const wanted = teams ?? [...new Set(all.flatMap(({ title }) => sides(title)))].filter((name) => fits(text, name)).slice(0, 1);
    const that = wanted.length ? pickDay(all.filter(({ title }) => wanted.every((one) => fits(title, one))), day) : [];
    market = that[0] ?? null;
    if (!market && !teams) {
      const name = game.replace(/\b\d{4}-\d\d-\d\d\b/, "").trim() || question;
      const near = (await gamesBetween(addDays(day, -6), addDays(day, 6)).catch(() => [])).filter(({ title }) => !EXTRA.test(title) && sides(title).length === 2 && sides(title).some((one) => fits(name, one) || fits(one, name))).sort((a, b) => Math.abs(Date.parse(a.date) - Date.parse(day)) - Math.abs(Date.parse(b.date) - Date.parse(day)))[0];
      const other = near && fromMarket(near);
      if (other?.score) return { ...told(other, { teams: null, question: "" }), sources: ["Polymarket public results"], answer: `${/^\W*(?:did|was|is|has)\b/i.test(question) ? "No. " : ""}I have no ${name.replace(/^the /i, "")} game on ${longDay(day)}. The nearest one: ${told(other, { teams: null, question: "" }).answer}` };
    }
  }
  const result = market && fromMarket(market);
  if (result?.score && result.closed) {
    const level = result.score[0] === result.score[1] && !result.winner ? " A shoot-out, if there was one, isn't counted in that score." : "";
    const others = !day && wide.filter(({ closed }) => closed).length > 1 ? " That is their latest finished meeting that I have." : "";
    return { ...told(result, { teams: teams ?? result.names, question, note: `${/World Cup|Cup of Nations|FA Cup|Champions League/.test(result.league ?? "") ? level : ""}${others}` }), sources: ["Polymarket public results"] };
  }
  if (result?.winner && result.closed) {
    const loser = result.names.find((one) => one !== result.winner && !has(one, result.winner));
    const lead = teams ? verdict({ question, teams, winner: result.winner, loser, a: 1, b: 0, game: { scoreless: true } }) : "";
    return { winner: result.winner, home_team: result.home, away_team: null, home_score: null, away_score: null, date: result.date, sources: ["Polymarket public results"], answer: `${lead}${result.winner} beat ${loser}${result.sets ? `, ${result.sets},` : ""}${result.date ? ` on ${longDay(result.date)}` : ""}.${result.sets ? "" : " I have the winner on record but not the score."}` };
  }
  const coming = games.filter(({ closed, date }) => !closed && date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (coming && (!day || day >= today)) return { winner: null, home_team: null, away_team: null, home_score: null, away_score: null, date: coming.date, verified: true, answer: `That game hasn't finished yet. ${coming.title.replace(/\s+vs\.?\s+/i, " against ")} is set for ${longDay(coming.date)}, so there is no result to give.` };

  const late = old ? null : await older();
  if (late) return late;
  const pages = final?.page ? [final.page] : await pagesOn(text.replace(/[^\p{L}\p{N} '-]/gu, " ").replace(/\b(?:who|won|what|was|is|the|final|score|result|of|did|beat|verify|confirm)\b/gi, " ").replace(/\s+/g, " ").trim(), 3).catch(() => []);
  const page = /\b(?:last|latest|most recent)\b/i.test(text) ? null : pages.find(({ title, text: said }) => /\d{4}|\bfinals?\b|super bowl|\bmatch\b|\bgame\b/i.test(title) && !/relations|rivalry|season$/i.test(title) && (!year || `${title} ${said}`.includes(year)) && (!teams || teams.every((one) => fits(`${title} ${said}`, one))));
  const line = page?.text.split(/(?<=[a-z\d)][.!?])\s+(?=[A-Z])/).filter((one) => !teams || (one.length < 320 && teams.every((name) => fits(one, name)))).filter((one) => /\b(?:won|beat|defeat\w*|victory|champions?|winners?|\d+\s?[–-]\s?\d+)\b/i.test(one)).slice(0, 2).join(" ");
  const nearest = old && (day || month) && teams ? await nearGame({ teams, text, day: day ?? month[0].replace(/\d\d$/, "15") }, env?.PAST).catch(() => null) : null;
  if (nearest) return { ...told(nearest, { teams, question: "" }), sources: nearest.sources, answer: `${/^\W*(?:did|was|is|has)\b/i.test(question) ? "No. " : ""}The records show no game between ${teams.join(" and ")} ${day ? `on ${longDay(day)}` : "that month"}. Their nearest meeting: ${told(nearest, { teams, question: "", note: nearest.note }).answer}` };
  if (line && (!year || `${page.title} ${line}`.includes(year))) return { winner: null, home_team: null, away_team: null, home_score: null, away_score: null, date: day, sources: ["Wikipedia"], answer: `${line} That is from the page on ${page.title}.` };
  throw notFound(`I couldn't find a finished game for ${(teams ? teams.join(" and ") : game || question).slice(0, 80)}${day ? ` on ${longDay(day)}` : ""}. Check the teams and the date.`);
}
