import { findCountry } from "../../lib/countries.js";
import { badInput, notFound } from "../../lib/errors.js";
import { has, pagesOn, plain, readMarket, searchEvents, winnerOf } from "../../lib/results.js";

const MONTHS = "January February March April May June July August September October November December".split(" ");
const longDay = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;
const FILLER = new Set("who what which when where how did does do was were is are has have had will would the a an of in on at to for by from and or that this it its their as be been than with into about out final finals result results outcome outcomes event events market happen happened happens occur occurred resolve resolved settle settled verify confirm check true false claim whether if please tell me say says said actual actually official officially end ended turn come take place took win won wins winner winners winning champion champions champion's championship title victory beat defeated become became get got year date yet ever".split(" "));
// Words that make an event a different one when only one side has them.
const SIDE = /\b(?:january|february|march|april|june|july|august|september|october|november|december|mvp|another|trailer|online|game|games|place|\d+(?:st|nd|rd|th)|pole|matchup|toss|halftime|gatorade|anthem|announcers?|second|third|2nd|3rd|4th|runner|margin|conference|division|region|group|stage|round|seed|ballot|popular|vote|votes|turnout|nominat\w*|nominees?|televote|jury|top|performer|perform|attend|say|women|womens|men|mens|t20|rugby|basketball|club|blitz|rapid|junior|u19|last|first|home|exact|state|states|electoral|governor|senate|house|vice|primary|tipping|unbeaten|sponsor|worn|brand|glove|boot|golden|speech|rigged|parlay|props|song|commercial|ads|athlete)\b/g;
const NORMAL = [[/\bbig game\b/gi, "super bowl"], [/\bpro football championship\b/gi, "super bowl"], [/\bpro football\b(?=.*champion)/gi, "super bowl"], [/\buefa champions league\b|\bucl\b/gi, "champions league"], [/\bfifa world cup\b/gi, "world cup"], [/\b(winter|summer) games\b/gi, "$1 olympics"], [/\beth\b/gi, "ethereum"], [/\b(?:academy awards?|oscars?)\b/gi, "oscars"], [/\bus presidential\b|\bunited states presidential\b/gi, "presidential"], [/\bformula (?:1|one)\b/gi, "f1"], [/\bafrica cup of nations\b/gi, "afcon"], [/\bfederal reserve\b|\bfomc\b/gi, "fed"], [/\binterest rates?\b/gi, "rates"], [/\bbtc\b/gi, "bitcoin"], [/\bgrand theft auto\b/gi, "gta"]];
const normal = (text) => NORMAL.reduce((said, [from, to]) => said.replace(from, to), text);
const keys = (text) => [...new Set(plain(normal(text)).split(" ").filter((word) => word.length > 1 && !FILLER.has(word)))];
const same = (a, b) => a === b || (a.length > 4 && b.length > 4 && (a.startsWith(b.slice(0, -1)) || b.startsWith(a.slice(0, -1))));
const inside = (list, word) => list.some((one) => same(one, word));
// "Before 2026" is about 2025.
const dated = (text) => text.replace(/\b(before|by)\s+(20\d{2})\b/gi, (_, word, year) => `${word} ${year - 1}`);
// $5,000, 5k and 5000 are one number.
const sizes = (text) => [...text.matchAll(/(?<![\d.])(\d[\d,]*(?:\.\d+)?)\s?(k|m|bn?|thousand|million|billion|trillion)?\b/gi)].map(([, digits, unit]) => Number(digits.replaceAll(",", "")) * ({ k: 1e3, t: 1e3, m: 1e6, b: 1e9 }[/^tr/i.test(unit ?? "") ? "" : unit?.[0].toLowerCase()] ?? (/^tr/i.test(unit ?? "") ? 1e12 : 1))).filter((size) => size >= 1000 && !(size >= 1900 && size <= 2100));
const yearsIn = (text) => [...text.matchAll(/\b((?:19|20)\d{2})(?:\s?[-–/]\s?(\d{2,4}))?\b/g)].flatMap(([, first, second]) => [first, ...(second ? [second.length === 2 ? first.slice(0, 2) + second : second] : [])]);

// How well an event answers what is asked, from 0 to 1.
const NATIONS = /^(?:ukrainian|russian|scottish|welsh|irish|canadian|chinese|indian|german|french|spanish|italian|dutch|turkish|greek|polish|danish|swedish|norwegian|egyptian|saudi|brazilian|mexican|japanese|korean|australian|belgian|portuguese|austrian|swiss|czech|croatian|serbian|romanian|israeli|iranian|bangladesh|pakistani)$/;
function closeness(event, wanted, years, today, past, amounts = [], extremes = []) {
  const title = keys(event.title);
  const markets = keys(event.markets.slice(0, 40).map(({ name, question }) => `${name} ${question}`).join(" "));
  const words = wanted.filter((word) => !/^(?:19|20)\d{2}$/.test(word));
  if (!words.length) return 0;
  const hit = words.reduce((sum, word) => sum + (inside(title, word) ? 1 : inside(markets, word) ? 0.8 : 0), 0) / words.length;
  const off = [...new Set(normal(event.title).toLowerCase().match(SIDE) ?? [])].filter((word) => !inside(wanted, word)).length;
  const missing = [...new Set(wanted.join(" ").match(SIDE) ?? [])].filter((word) => !inside(title, word) && !inside(markets, word)).length;
  const extras = title.filter((word) => !/^(?:\d+|english|nba|nfl|nhl|mlb|us|presidential|nasa|fifa|uefa)$/.test(word) && !inside(wanted, word));
  const abroad = extras.filter((word) => word.length > 3 && (findCountry(word) || NATIONS.test(word))).length;
  let score = hit - off * 0.25 - missing * 0.2 - extras.length * 0.06 - abroad * 0.3 - (past && !event.closed ? 0.12 : 0) + (/\b(?:winner|champion|win)\b/i.test(event.title) ? 0.12 : 0);
  // A figure or a proper word that the event never mentions makes it another event.
  if (amounts.length) score -= amounts.some((size) => sizes(`${event.title} ${event.markets.map(({ name, question }) => `${name} ; ${question}`).join(" ; ")}`).includes(size)) ? 0 : 0.5;
  if (words.length > 2) score -= words.filter((word) => word.length > 3 && !inside(title, word) && !inside(markets, word)).length * 0.12;
  score -= extremes.filter((word) => !has(event.title, word)).length * 0.3;
  const titleYears = yearsIn(dated(event.title));
  if (years.length === 1 && titleYears.length && !titleYears.includes(years[0])) return score - 0.6;
  const said = yearsIn(`${dated(event.title)} ${event.markets.map(({ name, question }) => `${name} ${question}`).join(" ")}`);
  if (years.length === 2 && years[1] - years[0] === 1) score += said.includes(years[0]) && said.includes(years[1]) ? 0.1 : event.ends.startsWith(years[1]) && event.ends.slice(5, 7) < "09" ? 0.08 : -0.5;
  else if (years.length) score += years.some((year) => said.includes(year)) ? 0.1 : said.length ? -0.5 : years.includes(event.ends.slice(0, 4)) ? 0.08 : -0.5;
  else if (event.closed) score += 0.05 - Math.min(0.1, Math.abs(Date.parse(today) - Date.parse(event.ends || today)) / 86_400_000 / 9000);
  return score;
}

const yesAt = (market) => { const at = market.outcomes.findIndex((one) => /^yes$/i.test(one)); return at < 0 ? null : market.prices[at]; };
const settledYes = (market) => market.closed && yesAt(market) > 0.98;
const nameOf = (market) => market.name.replace(/^(?:by|before|on|in)\s/i, "") || market.question.replace(/^will (?:the )?/i, "").replace(/\s(?:win|be|become)\b.*$/i, "");

const isClaim = (question) => /^\W*(?:please )?(?:verify|confirm|check (?:that|if|whether)|true or false|is it true|fact[- ]?check)\b|\b(?:right|correct|true)\s*\?/i.test(question);
const isYesNo = (question) => isClaim(question) || /^\W*(?:did|do|does|was|were|is|are|has|have|had|will|can)\b/i.test(question.split(/(?<=[.!?])\s+/).filter((part) => /\?/.test(part)).at(-1) ?? question);
const denied = (question) => /\b(?:didn'?t|did not|failed to|never|wasn'?t|was not|lost|lose|not win|no one)\b/i.test(question);

const MOVES = [[/\b(?:cut|cuts|lower\w*|decreas\w*|reduc\w*)\b/i, /decrease/i], [/\b(?:rais\w*|hik\w*|increas\w*)\b/i, /increase/i], [/\b(?:hold|held|pause\w*|unchanged|steady|no change)\b/i, /no change/i]];
const titled = (title) => title.replace(/\bBig Game\b/g, "Super Bowl").replace(/^(?:who|which [a-z]+) will win (?:the )?/i, "").replace(/\s*:\s*(?:winner|(\d{4}) champion)$/i, " $1").replace(/\b(?:winner|champion)\b/gi, " ").replace(/\s+/g, " ").trim();
// The one of several outcomes that the question names.
const pointed = (event, text) => event.markets.filter((market) => nameOf(market).length > 2 && (has(text, nameOf(market)) || (nameOf(market).split(" ").length > 1 && has(text, nameOf(market).split(" ").at(-1)) && /^\D{4,}$/.test(nameOf(market).split(" ").at(-1))))).sort((a, b) => Number(has(text, nameOf(b))) - Number(has(text, nameOf(a))) || nameOf(b).length - nameOf(a).length)[0] ?? null;
// Several outcomes, none of them named, can't settle a yes or no question.
const lacks = (event, question) => { const all = plain(normal(`${event.title} ${event.markets.map(({ name, question: asked }) => `${name} ${asked}`).join(" ")}`)); return (normal(question).replace(/['’]s\b/g, "").match(/(?<!^\W*)(?<![.?!]\s)\b\p{Lu}[\p{L}'’]{3,}/gu) ?? []).some((word) => !FILLER.has(plain(word)) && !inside(all.split(" "), plain(word))); };
const vague = (event, { question, text }) => isYesNo(question) && lacks(event, question) || isYesNo(question) && event.markets.length > 1 && !pointed(event, text) && !/\b(?:winner|champion|(?:who|which \w+) will win|when|by|before)\b/i.test(event.title) && !event.markets.some(({ question: asked }) => /\b(?:by|before)\b/i.test(asked)) && !MOVES.some(([wanted]) => wanted.test(question));
async function fromEvent(event, { question, text, short }) {
  const closed = event.markets.filter(({ closed: done }) => done);
  const winners = closed.filter(settledYes);
  const sure = winners[0] ?? (event.markets.length === 1 && event.markets[0].closed ? event.markets[0] : null);
  const when = sure ? (await readMarket(sure.slug).catch(() => null))?.settled ?? null : null;
  const title = event.title.replace(/\s*\?+\s*$/, "").trim();
  const base = { event: title, resolved_at: when, sources: ["Polymarket public results"] };
  const single = event.markets.length === 1 ? event.markets[0] : null;
  const flip = denied(question) && isYesNo(question);
  const lead = (yes) => (isYesNo(question) ? (yes !== flip ? "Yes. " : "No. ") : "");

  if (single) {
    const at = single.prices.findIndex((price) => price > 0.98);
    if (!single.closed || at < 0) return open(event, base);
    const outcome = single.outcomes[at];
    if (/^(?:yes|no)$/i.test(outcome)) {
      const yes = /^yes$/i.test(outcome);
      return { ...base, outcome, resolved_yes: yes, winner: null, answer: `${lead(yes) || (yes ? "Yes. " : "No. ")}The question "${single.question}" was settled as ${outcome}${when ? ` on ${longDay(when)}` : ""}.` };
    }
    const named = single.outcomes.find((one) => has(question, one));
    return { ...base, outcome, resolved_yes: named ? named === outcome : null, winner: outcome, answer: `${named && isYesNo(question) ? lead(named === outcome) : ""}${outcome} won: ${title}${when ? `, settled ${longDay(when)}` : ""}.` };
  }
  // One of several outcomes named in the question is checked by itself.
  const asked = pointed(event, text);
  const names = winners.map(nameOf);
  if (!winners.length) {
    if (asked?.closed && yesAt(asked) !== null && yesAt(asked) < 0.02) return { ...base, outcome: "No", resolved_yes: false, winner: null, answer: `${lead(false) || "No. "}"${asked.question}" was settled as No.${event.closed ? "" : " The rest of that event is still open."}` };
    return open(event, base);
  }
  const one = names.length === 1;
  const winner = one ? names[0] : null;
  const contest = /\b(?:winner|champion|(?:who|which \w+) will win)\b/i.test(event.title);
  const came = !contest && one && !/^(?:who|which)\b|\bof the year\b|election/i.test(event.title);
  const label = short && short.split(/\s+/).length <= 9 && !/[?]|\b(?:who|won|win|winner|did)\b/i.test(short) && keys(short).every((word) => /^\d+$/.test(word) || inside(keys(event.title), word)) ? short.replace(/^the /i, "") : titled(title);
  const line = came ? `"${winners[0].question}" was settled as Yes${when ? ` on ${longDay(when)}` : ""}.` : one ? `${winner} ${/\bof the year\b/i.test(event.title) && !contest ? `was named ${label}` : contest || /\belection\b/i.test(event.title) ? `won the ${label}` : `was the outcome of ${title}`}${when ? `. That was settled on ${longDay(when)}` : ""}.` : `These came true for ${title}: ${names.slice(0, 8).join("; ")}.`;
  const move = isYesNo(question) && one ? MOVES.find(([wanted]) => wanted.test(question)) : null;
  if (move && MOVES.some(([, kind]) => kind.test(winner))) { const yes = move[1].test(winner); return { ...base, outcome: winner, resolved_yes: yes !== flip, winner: null, answer: `${lead(yes)}The decision was ${winner}${when ? `, settled on ${longDay(when)}` : ""}.` }; }
  if (asked && isYesNo(question)) {
    const yes = settledYes(asked);
    return { ...base, outcome: yes ? nameOf(asked) : winner, resolved_yes: yes, winner, answer: `${lead(yes)}${line}` };
  }
  // The question names someone who isn't among the outcomes that won.
  const other = isYesNo(question) && one && !has(text, winner) && /\b(?:win|won|winner|champions?|elected|beat)\b/i.test(question);
  if (came && isYesNo(question)) return { ...base, outcome: "Yes", resolved_yes: !flip, winner: null, answer: `${lead(true)}${line}` };
  return { ...base, outcome: one ? winner : names.join("; ").slice(0, 200), resolved_yes: other ? false : one && isYesNo(question) && has(text, winner) ? true : null, winner, answer: `${other ? lead(false) : isYesNo(question) && one && has(text, winner) ? lead(true) : ""}${line}` };
}
function open(event, base) {
  const best = [...event.markets].filter((market) => !market.closed && yesAt(market) !== null).sort((a, b) => yesAt(b) - yesAt(a))[0];
  const chance = best ? Math.round(yesAt(best) * 1000) / 10 : null;
  return { ...base, outcome: "not decided", resolved_yes: null, winner: null, resolved_at: null, answer: `That isn't decided yet. ${base.event} is still open${event.ends ? `, with a closing date of ${longDay(event.ends)}` : ""}.${best && event.markets.length > 1 ? ` Traders give ${nameOf(best)} the best chance, at ${chance}%.` : chance !== null ? ` Traders put the chance at ${chance}%.` : ""}` };
}

// Older events, from the encyclopedia page and the structured record behind it.
async function fromPages({ question, text }, wanted, years) {
  const words = wanted.join(" ");
  const found = (await Promise.all([pagesOn(words, 4).catch(() => []), years.length && /\b(?:cup|league|open|championship)\b/i.test(words) ? pagesOn(`${years.at(-1)} ${wanted.filter((word) => !/^\d+$/.test(word)).join(" ")} final`, 3).catch(() => []) : [], text.length < 160 ? pagesOn(text.split("\n").at(-1).replace(/[^\p{L}\p{N}' -]/gu, " "), 3).catch(() => []) : []])).flat();
  const pages = found.filter(({ title }, at) => found.findIndex((one) => one.title === title) === at).filter(({ title }) => !/^list of|statistics|broadcast|squads?$|interference|aftermath|opinion poll|campaign|timeline|reactions|controvers|allegations|endorsements/i.test(title));
  const rated = pages.map((page, at) => { const title = keys(page.title); const body = keys(`${page.title} ${page.text.slice(0, 1500)}`); const rest = wanted.filter((word) => !/^(?:19|20)\d{2}$/.test(word)); return { page, score: (rest.filter((word) => inside(title, word)).length + rest.filter((word) => inside(body, word)).length) / Math.max(1, rest.length * 2) + (years.length ? (years.some((year) => page.title.includes(year)) ? (yearsIn(page.title).some((year) => !years.includes(year)) ? -0.1 : 0.3) : years.some((year) => page.text.includes(year)) ? 0.1 : -0.5) : 0) - at * 0.05 - [...new Set(normal(page.title).toLowerCase().match(SIDE) ?? [])].filter((word) => !inside(wanted, word) && !has(text, word)).length * 0.2 - title.filter((word) => !inside(wanted, word) && !/^(?:19|20)\d{2}$/.test(word)).length * 0.03 }; }).sort((a, b) => b.score - a.score);
  const best = rated[0];
  if (!best || best.score < 0.45) return null;
  const { page } = best;
  const winners = page.item ? await winnerOf(page.item).catch(() => []) : [];
  const lines = page.text.split(/(?<=[a-z\d)"][.!?])\s+(?=[A-Z])/);
  const about = keys(question).filter((word) => !/^\d+$/.test(word));
  const fit = (line) => about.filter((word) => inside(keys(line), word)).length + (/\b(?:won|elected|voted|landed|aborted|cancelled|rejected|approved|defeated)\b/i.test(line) ? 0.5 : 0);
  const telling = lines.filter((line) => /\b(?:won|wins?|winn\w+|beat|defeat\w*|elected|victory|awarded|champions?|succeeded|landed|passed|approved|rejected|signed|died|launched|voted|resulted|host\w*|held)\b/i.test(line)).sort((a, b) => fit(b) - fit(a));
  const strong = /%|\bper ?cent\b|\bresult(?:ed|ing)? in\b|\bside won\b|\bmajority\b|\bwas (?:won|held in)\b/i;
  const proof = [...new Set([telling.find((line) => strong.test(line)), telling[0] ?? lines[0]])].filter(Boolean).join(" ").slice(0, 520);
  const base = { event: page.title, resolved_at: null, sources: winners.length ? ["Wikidata", "Wikipedia"] : ["Wikipedia"] };
  const flip = denied(question);
  if (winners.length === 1 || (winners.length > 1 && /presidential/i.test(page.title))) {
    const [{ name, also }] = winners;
    const said = [name, ...also].some((one) => one.length > 2 && has(text, one)) || (name.split(" ").length > 1 && has(text, name.split(" ").at(-1)));
    const contested = isYesNo(question) && /\b(?:win|won|winner|champions?|elected|beat|defeat\w*|lose|lost)\b/i.test(question);
    return { ...base, outcome: name, resolved_yes: contested ? said !== flip : null, winner: name, answer: `${contested ? (said !== flip ? "Yes. " : "No. ") : ""}${name[0].toUpperCase()}${name.slice(1)} won the ${page.title}.${proof && !/^the \d+/i.test(proof) ? ` ${proof}` : ""}` };
  }
  return { ...base, outcome: null, resolved_yes: null, winner: null, answer: `${proof} That is from the page on ${page.title}.` };
}

export async function eventOutcome({ event = "", question = "" }, _env, now = new Date()) {
  const text = [question, event && !question.includes(event) ? event : ""].filter(Boolean).join("\n");
  if (!/[\p{L}\d]{2}/u.test(text)) throw badInput("Name the event, such as the 2026 NBA Finals.");
  const today = now.toISOString().slice(0, 10);
  const short = event && event.split(/\s+/).length <= 14 ? event : text;
  const wanted = keys(short).slice(0, 10);
  const years = yearsIn(text);
  const topic = wanted.filter((word) => !/^(?:19|20)\d{2}$/.test(word));
  // The search wants few words, so the topic is tried alone, with "winner" and with the year.
  const tries = [...new Set([topic.slice(0, 6).join(" "), `${topic.slice(0, 5).join(" ")} champion ${years[0] ?? ""}`.trim(), `${topic.slice(0, 5).join(" ")} winner`, `${topic.slice(0, 5).join(" ")} ${years[0] ?? "champion"}`, ...(/super bowl/.test(normal(short).toLowerCase()) ? ["big game champion", "super bowl champion"] : []), ...(question && question !== event ? [keys(question).slice(0, 6).join(" "), keys(question).filter((word) => !/^\d{1,3}$|^\d+k$/.test(word)).slice(0, 5).join(" ")] : [])])].filter((one) => one.trim().length > 2).slice(0, 7);
  const old = years.length > 0 && Math.max(...years.map(Number)) < 2021;
  const found = old ? [] : (await Promise.all(tries.map((one) => searchEvents(one, 12).catch(() => [])))).flat();
  const full = keys(text).slice(0, 16);
  const amounts = sizes(text);
  const extremes = [...new Set(text.toLowerCase().match(/\b(?:most|fewest|highest|lowest|youngest|oldest|fastest|biggest|largest)\b/g) ?? [])].filter((word) => !(word === "most" && /most recent/i.test(text)));
  const past = /^\W*(?:who won|did|was|were|(?:who|what|which(?: \w+)+) (?:was|were|became|got|took)|which \w+ won|what won|has|have)\b|\bwon\b/i.test(question);
  const seen = new Set();
  const rated = found.filter(({ slug, markets }) => markets.length && !seen.has(slug) && seen.add(slug)).map((one) => ({ one, score: Math.max(closeness(one, wanted, years, today, past, amounts, extremes), closeness(one, full, years, today, past, amounts, extremes)) })).sort((a, b) => b.score - a.score);
  const fair = rated.filter(({ one }) => !vague(one, { question: question || event, text }));
  // Something said to be over is looked for among settled events and pages before open ones.
  const over = past && /\b(?:won|win|winner|champions?|named|awarded|elected|crowned)\b/i.test(text) && years.length > 0 && Math.max(...years.map(Number)) <= Number(today.slice(0, 4));
  const best = over && fair[0] && !fair[0].one.closed && !fair[0].one.markets.some(settledYes) ? null : fair[0];
  if (best && best.score >= 0.72) return fromEvent(best.one, { question: question || event, text, short: event });
  const page = await fromPages({ question: question || event, text }, wanted, years).catch(() => null);
  if (page) return page;
  if (!best && fair[0]?.score >= 0.72 && !yearsIn(dated(fair[0].one.title)).some((year) => !years.includes(year))) return fromEvent(fair[0].one, { question: question || event, text, short: event });
  if (best && best.score >= 0.6) return fromEvent(best.one, { question: question || event, text, short: event });
  throw notFound(`I couldn't find a settled result for ${short.slice(0, 100)}. Name the event and its year.`);
}
