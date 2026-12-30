import { badInput } from "../../lib/errors.js";
import { findDates } from "../../lib/dates.js";
import { MODEL_SMALL, SMALL_NAME, askAbout, explained, phrases, tidy } from "../../lib/model.js";

const RULES = `You judge how likely one shipment is to arrive late, as a freight forwarder would, from the details given.
Weigh: where it is now against the promised date and the usual transit time for that route and mode; customs holds and missing papers; port, rail or airport congestion, strikes and closures; weather and season (typhoons June to November in the west Pacific, hurricanes June to November in the Atlantic, winter storms, Lunar New Year and year-end peaks); canal or conflict detours; transshipments; carrier record; special cargo (refrigerated, dangerous, oversized); and the buffer left.
- "low" (0.05 to 0.29): on schedule, a common route, enough buffer. "medium" (0.30 to 0.59): one real pressure, or little buffer. "high" (0.60 to 0.84): several pressures, or one serious one with no buffer. "critical" (0.85 to 0.98): already late or stopped, or the date can't be met.
- Few details and no warning sign means low or medium. Say what is assumed. Never invent events, dates or carrier names.
Fields: "delay_probability": a number from 0 to 1. "factors": 2 to 6 short phrases, the deciding ones first. "days": the likely delay in words, such as "2 to 4 days", or null when low. "reason": one or two plain sentences with the deciding facts. "action": one short sentence on what to do.`;

const LEVELS = [[0.85, "critical"], [0.6, "high"], [0.3, "medium"], [0, "low"]];
export const levelOf = (chance) => LEVELS.find(([from]) => chance >= from)[1];

// Weights for words that move the odds, for when the model is out.
const SIGNS = [
  [/\b(?:already|now|currently) (?:late|delayed|overdue)|\bmissed (?:its|the) (?:\w+ )?(?:connection|sailing|cut-?off|vessel|flight)|\bpast (?:its|the) (?:due|delivery) date|\bbehind (?:schedule|time)\b/i, 0.55, "it is already behind"],
  [/\b(?:customs|cbp|border)\b[^.]{0,40}\b(?:hold|held|exam|inspection|stopped|detain)|\b(?:held|stopped|detained|stuck|flagged)\b[^.]{0,40}\bcustoms\b/i, 0.4, "customs hold", "1 to 5 days"],
  [/\b(?:missing|incomplete|incorrect|wrong) (?:commercial )?(?:documents?|papers?|paperwork|invoice|certificate|hs code)|\b(?:documents?|papers?|paperwork|invoice|certificate of origin|packing list|bill of lading|hs code) (?:is|are|was|were) (?:still )?(?:missing|incomplete|wrong|incorrect|not (?:ready|filed|attached))/i, 0.3, "missing papers", "2 to 5 days"],
  [/\b(?:not|hasn['’]t|has not|haven['’]t) (?:yet )?(?:been )?(?:hand\w+|collected|picked up|shipped|dispatched|left)\b/i, 0.35, "it hasn't left yet", "2 to 5 days"],
  [/\bstrikes?\b|\blabou?r (?:action|dispute)|\bwalkout/i, 0.45, "strike", "3 to 7 days"],
  [/\b(?:hurricane|typhoon|cyclone|blizzard|snowstorm|winter storm|flood(?:ing|s)?|severe (?:weather|storms?)|storms?)\b/i, 0.4, "bad weather", "1 to 4 days"],
  [/\bice (?:warning|conditions?)|\bicing\b|\bfog\b|\bheavy (?:snow|rain|seas?)|\bgales?\b/i, 0.2, "bad weather"],
  [/\b(?:refrigerated|perishable|vaccines?|cold chain|hours? of cooling)\b/i, 0.1, "goods that can't wait"],
  [/\b(?:one|1) (?:spare|extra) day\b|\b(?:one|1) day (?:of )?(?:buffer|spare|slack)\b/i, 0.1, "one spare day"],
  [/\b(?:road|port|airport|route|border|bridge|terminal|motorway|highway) (?:is |was |are )?(?:now )?clos(?:ed|ure)\b/i, 0.35, "a closure on the way", "1 to 4 days"],
  [/\b(?:flight|sailing|departure|collection|train|truck|booking)\b[^.]{0,20}\bcancell?ed\b|\bbreakdown\b|\bbroke(?:n)? down\b|\bpuncture\b|\brolled (?:over|to the next)/i, 0.45, "a cancelled leg or a breakdown", "1 to 3 days"],
  [/\b(?:permit|licen[cs]e|certificate|form)\b[^.]{0,50}\b(?:does not|doesn't|not|missing|lacks?|without)\b|\b(?:missing|lacks?|without|no) (?:an? |the )?(?:\w+ )?(?:permit|licen[cs]e|certificate)\b/i, 0.45, "a missing permit", "2 to 7 days"],
  [/\bcongest(?:ion|ed)|\bbacklog|\bqueues?\b|\bat anchor\b|\bwaiting for (?:a )?berth/i, 0.35, "congestion", "2 to 7 days"],
  [/\b(?:red sea|suez|bab[- ]el|houthi|\bwar\b|conflict|rerout|cape of good hope|canal (?:closure|drought|restrictions))/i, 0.45, "a detour or conflict on the route", "10 to 14 days"],
  [/\b(?:fault|malfunction|alarm|damag\w+|leak\w*|temperature (?:excursion|rise|above))\b/i, 0.25, "a fault with the goods or the equipment", "1 to 2 days"],
  [/\b(?:peak season|holiday (?:rush|season|peak)|black friday|chinese new year|lunar new year|golden week)/i, 0.15, "peak season"],
  [/\btransshipment|\btwo connections|\bmultiple (?:stops|connections)/i, 0.1, "transshipment"],
  [/\b(?:no buffer|tight (?:deadline|schedule|window|connection)|just[- ]in[- ]time)/i, 0.15, "little buffer"],
  [/\b(?:on (?:time|schedule)|cleared customs|out for delivery|no (?:known )?(?:delays|disruptions|issues)|clear (?:weather|skies|roads)|(?:all )?papers? (?:is |are )?(?:ready|complete)|ahead of schedule|customs cleared|no exceptions?|as planned|\d+ days? (?:of )?buffer)/i, -0.2, "no sign of trouble"],
];

const TIMES = { eta: /\b(?:eta|estimated arrival|expected(?: arrival)?|now due|arrives?|arrival)\b["\s:]*(?:on |is )?(\d{4}-\d\d-\d\d)/i, promised: /\b(?:promised(?: (?:date|for|by))?|deadline|due(?: date| by)?|required by|needed by)\b["\s:]*(?:on |is )?(\d{4}-\d\d-\d\d)/i };

// The dates or day counts given can already show that the promise can't be met.
function daysOver(text) {
  const [eta, promised] = [TIMES.eta, TIMES.promised].map((pattern) => Date.parse(text.match(pattern)?.[1] ?? ""));
  if (eta && promised) return (eta - promised) / 86_400_000;
  // Days needed against days left, or days taken against the usual time.
  const due = Number(text.match(/\b(?:due|deliver\w*|needed|deadline)\b[^.\d]{0,20}\bin (\d+) days?\b/i)?.[1]);
  const takes = Number(text.match(/\b(?:transit|journey|delivery|shipping)(?: time)? (?:takes|is|of)\s+(?:about |around )?(?:\d+ (?:to|-) )?(\d+) days?\b|\btakes (?:about |around )?(?:\d+ (?:to|-) )?(\d+) days?\b/i)?.slice(1).find(Boolean));
  if (due && takes && takes > due) return takes - due;
  const spent = Number(text.match(/\b(\d+) days? (?:in transit|on the (?:way|road|water)|at sea)\b/i)?.[1]);
  const usual = Number(text.match(/\b(?:normal|usual|average|standard|expected)(?:ly)?(?: transit)?(?: time)? (?:is|takes|of)?\s*(?:\d+ (?:to|-) )?(\d+)(?: days?)?\b/i)?.[1]);
  if (spent && usual && spent > usual) return spent - usual;
  // Dates written out: the promised day against the day it was last seen under way.
  const said = [...text.matchAll(/\b(eta|estimated arrival|due|promised(?: (?:for|by))?|deadline|expected|deliver(?:y|ed)? by|needed by)\b[^.;]{0,20}?((?:\d{1,2} [A-Z][a-z]{2,8}|[A-Z][a-z]{2,8} \d{1,2})(?:,? \d{4})?)/gi)][0];
  const seen = [...text.matchAll(/\b(?:still|yet to|hasn['’]t|has not|not (?:yet )?(?:arrived|delivered|moved|left)|now (?:expected|due)|revised|new eta|today is|as of)\b[^.;]{0,60}?((?:\d{1,2} [A-Z][a-z]{2,8}|[A-Z][a-z]{2,8} \d{1,2})(?:,? \d{4})?)/gi)][0];
  if (said && seen && said.index !== seen.index) {
    const year = () => new Date().getUTCFullYear();
    const [[due], [last]] = [said[2], seen[1]].map((date) => findDates(date, year).dates);
    if (due && last && last > due) return (Date.parse(last) - Date.parse(due)) / 86_400_000;
  }
  const next = Number(text.match(/\bnext (?:sailing|flight|vessel|departure)[^.\d]{0,12}(\d+) days?\b/i)?.[1]);
  const left = Number(text.match(/\b(?:due|promised|deadline)[^.\d]{0,12}(\d+) days?\b/i)?.[1]);
  return next && left ? next - left : 0;
}

export function byRules(text) {
  const over = daysOver(text);
  if (over > 0) return { chance: 0.95, factors: [`${over} ${over === 1 ? "day" : "days"} past the promised date`, ...new Set(SIGNS.filter(([pattern, weight]) => weight > 0 && pattern.test(text)).map(([, , name]) => name))].slice(0, 6), days: `at least ${over} ${over === 1 ? "day" : "days"}`, reason: `By the dates given, it arrives ${over} ${over === 1 ? "day" : "days"} or more after the promised date.`, action: "Tell the receiver now and ask the carrier for a faster route or a new date.", judgedBy: "rules" };
  const hits = SIGNS.filter(([pattern]) => pattern.test(text));
  // Critical is for a shipment already behind, or with three pressures at once.
  const chance = Math.min((hits.some(([, , name]) => /already behind/.test(name)) || hits.filter(([, weight]) => weight >= 0.3).length > 2) ? 0.95 : 0.84, Math.max(0.08, hits.reduce((sum, [, weight]) => sum + weight, 0.2)));
  const bad = hits.filter(([, weight]) => weight > 0).sort((a, b) => b[1] - a[1]);
  const days = bad.find(([, , , span]) => span)?.[3] ?? null;
  return { chance: Math.round(chance * 100) / 100, factors: [...new Set((bad.length ? bad : hits).map(([, , name]) => name))].slice(0, 6), days, reason: bad.length ? `The main pressure is ${/hold$/.test(bad[0][2]) ? "a " : ""}${bad[0][2]}${bad[1] ? `, with ${bad.slice(1, 3).map(([, , name]) => name).join(" and ")} on top` : ""}.` : hits.length ? `The details mention ${hits.map(([, , name]) => name).join(", ")}.` : "The details show no warning sign, so this is the ordinary risk for a shipment.", action: chance >= 0.6 ? "Tell the receiver now and ask the carrier for a new date." : "Check the tracking again before the promised date.", judgedBy: "rules" };
}

export async function delayRisk({ shipment, question = "" }, ai) {
  const text = question && question !== shipment ? `${shipment}\n\nThe whole request: ${question}` : shipment;
  if (text.replace(/[^\p{L}]/gu, "").length < 6) throw badInput("Describe the shipment: the route, the carrier or mode, the dates and where it is now.");
  const found = await askAbout(ai, RULES, text, ({ delay_probability, factors, days, reason, action }) => {
    const chance = Number(delay_probability);
    const why = tidy(reason, 500);
    if (delay_probability === null || !(chance >= 0 && chance <= 1) || !why) return null;
    return { chance: Math.round(chance * 100) / 100, factors: phrases(factors), days: tidy(days, 40) || null, reason: why, action: tidy(action, 200), judgedBy: SMALL_NAME };
  }, { model: MODEL_SMALL }).catch(() => byRules(text));
  if (found.general) return explained(found);
  const level = levelOf(found.chance);
  const summary = `${found.reason}${found.days && level !== "low" ? ` Likely delay: ${found.days}.` : ""}${found.action ? ` ${found.action}` : ""}`;
  return {
    risk_level: level, delay_probability: found.chance, factors: found.factors, expected_delay: level === "low" ? null : found.days, summary, judged_by: found.judgedBy,
    answer: `${found.reply ? `${found.reply} ` : ""}${level.replace(/^./, (letter) => letter.toUpperCase())} risk of delay, with a probability of ${found.chance.toFixed(2)}.${found.factors.length ? ` Factors: ${found.factors.join("; ")}.` : ""} ${summary}`,
  };
}
