import { addDays, findDates, latestYear, nextYear } from "../../lib/dates.js";
import { badInput, notFound } from "../../lib/errors.js";
import { gamesBetween, readMarket, searchEvents } from "../../lib/results.js";
import { EXTRA, fits, fromMarket, gameResult, longDay, pickDay, proOnly, short, sides, teamsIn } from "../games/game.js";

const PERIODS = { Q1: "in the 1st quarter", Q2: "in the 2nd quarter", Q3: "in the 3rd quarter", Q4: "in the 4th quarter", HT: "at half-time", OT: "in overtime", "1H": "in the first half", "2H": "in the second half", P1: "in the 1st period", P2: "in the 2nd period", P3: "in the 3rd period" };
const NEXT = /\b(?:next|upcoming|when (?:do|does|is|are|will)|schedul\w*|kick[- ]?off|tip[- ]?off|play next|start time)\b/i;
const LIVE = /\b(?:live|now|current\w*|right now|at the moment|in progress|so far|leading|winning|today|tonight)\b/i;
const clock = (start) => (/T\d\d:\d\d/.test(start ?? "") ? ` at ${start.slice(11, 16)} UTC` : "");
const teamIn = (text) => text.replace(/\?/g, "").match(/\b(?:the |did |do |are |is |for |of )?((?:[\p{Lu}\d][\p{L}\d.&'-]*)(?: (?:[\p{Lu}\d][\p{L}\d.&'-]*|of|and|de))*)(?=\s*(?:'s)?\s*(?:game|match|score|play|playing|win|won|lose|lost|doing|leading|right|now|live|latest|last|next|$|,))/u)?.[1] ?? null;

const placed = (game) => (game.home || game.neutral || !game.league ? game : { ...game, home: /^(?:NBA|NFL|NHL|MLB|WNBA|college|women)/.test(game.league) ? game.names[1] : game.names[0] });
const scheduled = (found) => { const game = placed(found); return { status: "scheduled", home_team: game.home, away_team: game.home === game.names[0] ? game.names[1] : game.home ? game.names[0] : null, home_score: null, away_score: null, date: game.date, answer: `${game.names[0]} against ${game.names[1]} hasn't started. It is set for ${longDay(clock(game.start) ? game.start.slice(0, 10) : game.date)}${clock(game.start)}${game.league ? `, ${game.league}` : ""}.` }; };

export async function scoreNow(input, env, now = new Date()) {
  const out = await find(input, env, now);
  const asks = /^\W*(?:is|are)\b[^?]*\b(?:playing|on|live)\b/i.test(input.question ?? "") && /\b(?:now|live|currently|at the moment)\b/i.test(input.question);
  return asks && out.status !== "in progress" ? { ...out, answer: `No, not right now. ${out.answer.replace(/^(?:Yes|No)\. /, "")}` } : out;
}

async function find({ game = "", question = "" }, env, now) {
  const text = [question, game && !question.includes(game) ? game : ""].filter(Boolean).join("\n");
  if (!/\p{L}{2}/u.test(text)) throw badInput("Name the teams or the fixture, such as Lakers vs Celtics.");
  const today = now.toISOString().slice(0, 10);
  const said = text.replace(/\byesterday\b/i, addDays(today, -1)).replace(/\b(?:today|tonight)\b/i, today).replace(/\btomorrow\b/i, addDays(today, 1)).replace(/\blast night\b/i, addDays(today, -1));
  const day = findDates(said, (NEXT.test(text) ? nextYear : latestYear)(today)).dates[0] ?? null;
  const teams = teamsIn(game, question);
  const team = teams ? null : teamIn(game) ?? teamIn(question) ?? game.trim().slice(0, 60);
  // Anything older than last week is a past result.
  const year = text.match(/\b(?:18|19|20)\d{2}\b/)?.[0];
  if ((day && day < addDays(today, -7)) || (!day && year && year < today.slice(0, 4))) return { status: "final", ...(await gameResult({ game, question }, env, now)) };
  const both = (title) => (teams ?? [team]).every((one) => fits(title, one));

  // Games on now or coming up, for the pair or for one team.
  let open = [];
  if (!day || day >= today) {
    const named = teams ? (await searchEvents(`${short(teams[0])} vs. ${short(teams[1])}`, 20).catch(() => [])).filter(({ title, closed }) => !closed && !EXTRA.test(title) && /\bvs\.?\s/i.test(title) && both(title)) : [];
    const read = await Promise.all(named.slice(0, 3).map(({ slug, markets }) => readMarket(markets[0]?.slug ?? slug).catch(() => null)));
    open = read.filter(Boolean);
    if (!open.length) open = (await gamesBetween(addDays(today, -1), addDays(day ?? today, day ? 1 : 8), undefined, "false").catch(() => [])).filter(({ title }) => !EXTRA.test(title) && sides(title).length === 2 && sides(title).some((one) => fits(one, (teams ?? [team])[0])) && both(title));
    open = proOnly(open, text);
    open.sort((a, b) => String(a.start ?? a.date).localeCompare(String(b.start ?? b.date)));
  }
  const live = open.find((one) => (one.live || (one.score && !one.ended && one.date <= today)) && one.score);
  if (live && !(NEXT.test(text) && !LIVE.test(text))) {
    const game1 = fromMarket(live);
    if (game1?.score) {
      const [a, b] = game1.score;
      const home = game1.home ?? game1.names[0];
      const first = home === game1.names[0];
      const where = PERIODS[live.period] ?? (live.period ? `(${live.period})` : "");
      return { status: "in progress", home_team: home, away_team: first ? game1.names[1] : game1.names[0], home_score: first ? a : b, away_score: first ? b : a, date: game1.date, answer: `It's on now: ${a === b ? `${game1.names[0]} and ${game1.names[1]} are level at ${a}-${b}` : `${a > b ? game1.names[0] : game1.names[1]} lead ${a > b ? game1.names[1] : game1.names[0]} ${Math.max(a, b)}-${Math.min(a, b)}`}${where ? ` ${where}` : ""}${live.elapsed ? `, ${live.elapsed} on the clock` : ""}. The score can change by the minute.` };
    }
  }
  const coming = open.map(fromMarket).filter((one) => one && one.date >= today && (!day || Math.abs(Date.parse(one.date) - Date.parse(day)) <= 86_400_000));
  const past = /\b(?:last|latest|most recent|previous)\b/i.test(text);
  if (coming[0] && ((NEXT.test(text) && !past) || (day && day > today))) return scheduled(coming[0]);

  // Later today: the fixture first, and their last meeting after it.
  if (teams && coming[0]?.date === today && !day) {
    const before = await gameResult({ game: teams.join(" vs "), question: "" }, env, now).catch(() => null);
    const next = scheduled(coming[0]);
    return { ...next, answer: `${next.answer}${before?.home_score !== null && before ? ` Last time, ${before.answer.replace(/ That is their latest.*$/, "")}` : ""}` };
  }
  if (!teams && /super bowl|\bfinals?\b/i.test(text)) return { status: "final", ...(await gameResult({ game, question }, env, now)) };

  // The latest finished one, for a single team: the last days, then the last weeks.
  if (!teams) {
    for (const [from, to] of day ? [[addDays(day, -1), addDays(day, 1)]] : [[addDays(today, -4), today], [addDays(today, -12), addDays(today, -4)], [addDays(today, -24), addDays(today, -12)]]) {
      const all = (await gamesBetween(from, to).catch(() => [])).filter(({ title }) => !EXTRA.test(title) && sides(title).length === 2 && sides(title).some((one) => fits(one, team)));
      const found = proOnly(all, text);
      const list = day ? pickDay(found, day) : found.sort((a, b) => String(b.start ?? b.date).localeCompare(String(a.start ?? a.date)));
      const last = list.map(fromMarket).find((one) => one?.score);
      if (last) {
        const done = await gameResult({ game: `${last.names[0]} vs ${last.names[1]} ${last.date}`, question }, env, now).catch(() => null);
        if (done?.home_score !== null && done) return { status: "final", ...done, answer: `${done.answer}${!day && coming[0] ? ` Their next game is ${coming[0].names.join(" against ")} on ${longDay(coming[0].date)}.` : ""}` };
      }
    }
    if (coming[0]) return scheduled(coming[0]);
    throw notFound(`I couldn't find a recent game for ${String(team).slice(0, 60)}. Give both teams and the date.`);
  }
  const done = await gameResult({ game, question }, env, now).catch((error) => { if (coming[0]) return null; throw error; });
  if (!done || (done.winner === null && coming[0])) return scheduled(coming[0]);
  return { status: done.winner || done.home_score !== null ? "final" : "scheduled", ...done };
}
