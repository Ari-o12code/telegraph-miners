import { lengths, sayLength } from "../../lib/duration.js";
import { sayMoney } from "../../lib/money.js";
import { percent } from "../uptime/sums.js";
import { creditFor, leadFor, stepsIn } from "./sums.js";

const num = (text) => Number(String(text).replaceAll(",", ""));
const say = (value) => value.toLocaleString("en-US", { maximumFractionDigits: 2 });
const N = "(\\d[\\d,]*)";
const GOALS = /\b(?:sla|slo|targets?|goals?|requir\w*|promis\w*|guarante\w*|commit\w*|contract\w*|agree\w*|must|minimum|at least|threshold|obligation|standard|against|ask\w* for)\b/gi;
const PERCENTS = /(?<![\d.])(\d{1,3}(?:\.\d+)?)\s*(?:%|percent\b)/gi;

// The percentage that sits closest to a word such as "target" or "SLA".
export function goalIn(text, skip = []) {
  const plain = text.replace(/\d{1,3}(?:\.\d+)?\s*%\s*(?:service\s*)?(?:credits?|refund|discount|off)\b[^.;]{0,60}?\d{2}(?:\.\d+)?\s*%/gi, (part) => " ".repeat(part.length));
  const words = [...plain.matchAll(GOALS)].map(({ index }) => index);
  const all = [...plain.matchAll(PERCENTS)].map((match) => ({ value: Number(match[1]), at: match.index })).filter(({ value }) => value > 0 && value <= 100 && !skip.includes(value));
  if (!all.length) return null;
  const gap = ({ at }) => Math.min(...words.map((word) => (word <= at ? at - word : (word - at) * 1.2)), 400);
  return [...all].sort((a, b) => gap(a) - gap(b))[0].value;
}

const lead = (met, text) => {
  const said = leadFor(met, text);
  if (said) return `${said}the`;
  if (/\bpass or fail\b/i.test(text)) return `${met ? "Pass" : "Fail"}. The`;
  if (/(?:^|[.!?]\s+)(?:met|compliant|kept|breach(?:ed)?|passed)\?/i.test(text)) return `${met !== /\bbreach(?:ed)?\?/i.test(text) ? "Yes" : "No"}, the`;
  return "The";
};
const more = (good, all, goal) => Math.max(0, Math.ceil((goal / 100) * all - 1e-9) - good);
function rated({ good, all, goal, text, thing, how }) {
  const reached = (good / all) * 100;
  if (goal === null) return { service: null, uptime_pct: Number(reached.toFixed(4)), sla_target_pct: null, compliant: null, period: null, answer: `The result is ${percent(reached)}: ${how}. Give the promised percentage to say whether that keeps the SLA.` };
  const met = reached >= goal - 1e-9;
  const allowed = Math.floor(all * (1 - goal / 100) + 1e-6);
  const bad = all - good;
  return {
    service: null, uptime_pct: Number(reached.toFixed(4)), sla_target_pct: goal, compliant: met, period: null,
    answer: `${lead(met, text)} SLA was ${met ? "met" : "breached"}. The result is ${percent(reached)} against ${goal}%: ${how}. ${goal}% of ${say(all)} allows ${say(allowed)} ${thing} to miss, and ${say(bad)} did${met ? `, which leaves ${say(allowed - bad)}` : `, so it was short by ${say(more(good, all, goal))}`}.${/\bbudget\b/i.test(text) && allowed > 0 ? ` That used ${say((bad / allowed) * 100)}% of the error budget.` : ""}`,
  };
}

const LATE = "(?:(?:\\w+ ){0,3}(?:late|delayed|not on time|missed (?:their|the) (?:slot|window|date)))";
const SHORT = "(?:(?:\\w+ ){0,3}(?:incomplete|short(?:-shipped| shipped)?|partial|damaged|wrong|not in full|missing items|under-?delivered))";
// On time in full: an order counts only when it is both.
export function onTimeInFull(text) {
  if (!/\botif\b|\bon[- ]time[- ](?:and[- ])?in[- ]full\b|\bdifot\b/i.test(text) && !(/\blate\b/i.test(text) && /\b(?:incomplete|short|partial|damaged)\b/i.test(text))) return null;
  const pick = (pattern) => { const match = text.match(new RegExp(pattern, "i")); return match ? num(match[1]) : null; };
  const unit = "(?:orders?|deliver(?:y|ies)|shipments?|loads?|consignments?|parcels?|packages?|drops?|lines?|units)";
  const all = pick(`${N}\\s+(?:\\w+ ){0,2}?${unit}`) ?? pick(`\\bout of\\s+${N}`);
  if (!all) return null;
  const late = pick(`${N}\\s+(?:of them |of those |orders |deliveries |shipments )?(?:were |was |arrived |came |had been )?${LATE}`);
  const short = pick(`${N}\\s+(?:of them |of those |orders |deliveries |shipments )?(?:were |was |arrived |came |had been )?${SHORT}`);
  const both = pick(`${N}\\s+(?:of (?:them|those|these) )?(?:\\w+ ){0,4}?both\\b`) ?? pick(`\\bboth\\b[^.;,\\d]{0,24}${N}`) ?? pick(`\\boverlap\\w*\\b[^.;,\\d]{0,16}${N}`) ?? pick(`${N}\\s+(?:\\w+ ){0,2}overlap`);
  const goal = goalIn(text);
  if (late !== null && short !== null) {
    const twice = both ?? 0;
    const bad = late + short - twice;
    if (bad > all) return null;
    const note = both === null && !/\bno (?:overlap|order\w* (?:was|were) both)|\bseparate\b|\bdifferent (?:orders|deliveries)\b|\bnone\b[^.]*\bboth\b/i.test(text) ? `, taking the late and incomplete ones as separate` : twice ? `, since the ${say(twice)} that were both count once` : "";
    return rated({ good: all - bad, all, goal, text, thing: "deliveries", how: `${say(late)} late plus ${say(short)} incomplete${twice ? ` less ${say(twice)} counted twice` : ""} is ${say(bad)} that failed, so ${say(all - bad)} of ${say(all)} were on time and in full${note}` });
  }
  const timely = pick(`${N}\\s+(?:\\w+ ){0,3}?on time(?! (?:and )?in full)`);
  const full = pick(`${N}\\s+(?:\\w+ ){0,3}?(?<!on time )(?<!on time and )(?:in full|complete)\\b`);
  const good = both ?? pick(`${N}\\s+(?:\\w+ ){0,4}?on time (?:and )?in full`);
  if (good !== null && good <= all) return rated({ good, all, goal, text, thing: "deliveries", how: `${say(good)} of ${say(all)} were both on time and in full` });
  if (timely !== null && full !== null) {
    const low = Math.max(0, timely + full - all);
    const [least, most] = [low, Math.min(timely, full)].map((one) => (one / all) * 100);
    const sure = goal === null ? null : least >= goal ? true : most < goal ? false : null;
    return { service: null, uptime_pct: null, sla_target_pct: goal, compliant: sure, period: null, answer: `${sure === null ? "It depends on the overlap, which isn't given." : `${lead(sure, text)} SLA was ${sure ? "met" : "breached"} either way.`} ${say(timely)} on time and ${say(full)} in full of ${say(all)} puts the on-time-in-full result between ${percent(least)} and ${percent(most)}${goal === null ? "" : `, against ${goal}%`}. Count the orders that were both to settle it.` };
  }
  if (late !== null || short !== null) return rated({ good: all - (late ?? short), all, goal, text, thing: "deliveries", how: `${say(late ?? short)} of ${say(all)} were ${late !== null ? "late" : "incomplete"}` });
  return null;
}

const THINGS = "(tickets?|calls?|requests?|cases?|incidents?|orders?|deliver(?:y|ies)|shipments?|invoices?|claims?|transactions?|payments?|messages?|emails?|checks?|probes?|visits?|jobs?|samples?|queries|chats?|minutes?|hours?|appointments?|repairs?|parcels?|pickups?|tests?)";
const BAD = /\b(?:breach\w*|miss\w*|late|fail\w*|errors?|error(?:ed)?|dropped|rejected|exceed\w*|overdue|over (?:the )?(?:limit|target|time)|not (?:met|answered|resolved)|lost|wrong|5xx|down|timed out)\b/i;
const FINE = /\b(?:within|on time|met|answered|resolved|succeed\w*|successful\w*|passed|completed|up|closed|delivered|handled|correct\w*|accepted)\b/i;
// "250 tickets, 231 answered in time" and "9,600 of 12,000,000 failed".
export function shares(text) {
  if (/\bmore tickets\b/i.test(text)) return null;
  const plain = text.replace(/\bwithin (?:the )?\d[\d,.]*[ -]?(?:hours?|minutes?|seconds?|days?|h|m|s)\b/gi, "within the limit").replace(/(\d)\s?%/g, "$1%");
  const of = plain.match(new RegExp(`${N}\\s+(?:${THINGS}\\s+)?(?:\\w+ ){0,3}?(?:out of|of)\\s+(?:the |our |its |all )?${N}(?!\\s*%)\\s*(?:(?:[a-z][a-z-]*(?: \\d)? ){0,3}?${THINGS})?`, "i"));
  let part; let all; let thing; let around;
  if (of && num(of[3]) >= num(of[1])) { [part, all, thing] = [num(of[1]), num(of[3]), of[4] ?? of[2]]; around = plain.slice(Math.max(0, of.index - 24), of.index + of[0].length + 40); if (BAD.test(plain.slice(of.index + of[0].length, of.index + of[0].length + 30)) || BAD.test(of[0])) around = plain.slice(of.index, of.index + of[0].length + 40); else if (FINE.test(plain.slice(of.index, of.index + of[0].length + 40))) around = "within"; }
  else {
    const total = plain.match(new RegExp(`${N}\\s+(?:\\w+ ){0,2}?${THINGS}`, "i"));
    if (!total) return null;
    [all, thing] = [num(total[1]), total[2]];
    const rest = plain.slice(total.index + total[0].length);
    const next = rest.match(new RegExp(`(?<![\\d.$€£])${N}(?!\\s*%|\\.\\d|\\s*(?:hours?|minutes?|seconds?|days?|ms)\\b)\\s*((?:\\w+[ -]?){1,6})`, "i"));
    if (!next || num(next[1]) > all || !(BAD.test(next[2]) || FINE.test(next[2]))) return null;
    part = num(next[1]);
    around = next[2];
  }
  if (!all || (/^(?:minutes?|hours?)$/i.test(thing ?? "") && !/\b(?:up|down|available|unavailable)\b/i.test(text))) return null;
  if (!thing && (!/\b(?:sla|slo|target|service level)\b/i.test(text) || /\b(?:outages?|down(?:time)?|offline)\b/i.test(text))) return null;
  const bad = BAD.test(around);
  const good = bad ? all - part : part;
  const unit = thing?.replace(/^(\w)/, (letter) => letter.toLowerCase()) ?? "cases";
  return rated({ good, all, goal: goalIn(plain), text, thing: /s$/.test(unit) ? unit : `${unit.replace(/y$/, "ie")}s`, how: `${say(good)} of ${say(all)} ${/s$/.test(unit) ? unit : `${unit.replace(/y$/, "ie")}s`} met it${bad ? `, since ${say(part)} didn't` : ""}` });
}

// Several months or several vendors, each with its own percentage.
export function eachOne(text) {
  const goal = goalIn(text);
  if (goal === null) return null;
  const rows = [...text.matchAll(/\b((?:[Vv]endor|[Pp]rovider|[Ss]upplier|[Rr]egion|[Ss]ervice|[Ss]ite|[Hh]ost|[Tt]eam|[Ww]eek|[Zz]one|[Cc]arrier|Q)\s*[A-Z0-9]\w*|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?:\s+\d{4})?|[a-z]{2,4}-[a-z]+(?:-\d)?|[A-Z][\w.-]{1,20})\s*(?:had|has|was|at|ran|=|:|got|reached|achieved|delivered|recorded|showed|\()?\s*(?:an? )?(?:uptime (?:of|was) |availability (?:of|was) )?(\d{2,3}(?:\.\d+)?)\s*(?:%|percent)?(?=[\s,;.)]|$)/g)]
    .map(([, name, value]) => ({ name: name.trim(), value: Number(value) })).filter(({ name, value }) => value >= 50 && value <= 100 && value !== goal && !/^(?:SLA|SLO|Target|Is|The|Uptime|Credits?|Below|Q)$/i.test(name));
  if (rows.length < 2 || new Set(rows.map(({ name }) => name)).size < 2) return null;
  const [kept, missed] = [rows.filter(({ value }) => value >= goal), rows.filter(({ value }) => value < goal)];
  const show = (list) => list.map(({ name, value }) => `${name} (${value}%)`).join(", ");
  const asksMiss = /\b(?:which|who|what)\b[^?]*\b(?:miss\w*|breach\w*|fail\w*|below)\b/i.test(text);
  const first = asksMiss ? (missed.length ? `${show(missed)} missed the ${goal}% SLA` : `None missed the ${goal}% SLA`) : kept.length ? `${show(kept)} met the ${goal}% SLA` : `None met the ${goal}% SLA`;
  const then = asksMiss ? (kept.length ? `${show(kept)} met it` : "") : missed.length ? `${show(missed)} missed it` : "";
  return { service: null, uptime_pct: null, sla_target_pct: goal, compliant: missed.length === 0, period: null, answer: `${first}${then ? `, while ${then}` : ""}. In a 30-day month ${goal}% allows ${sayLength(2_592_000 * (1 - goal / 100))} of downtime.` };
}

const MONTH = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const CLOCK = /(?:(\d{4})-(\d\d)-(\d\d)[T ]\s*)?\b(\d{1,2})[:.](\d\d)\s*(am|pm)?\b(?:\s*(?:UTC|GMT|WAT))?(?:\s*(?:on\s+)?(?:the\s+)?(?:(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([A-Z][a-z]{2})[a-z]*|([A-Z][a-z]{2})[a-z]*\s+(\d{1,2})))?(\s*(?:the )?next day)?/g;
// A start and an end written as clock times, against a limit.
export function clocks(text) {
  const times = [...text.matchAll(CLOCK)].filter((match) => Number(match[4]) < 24 && Number(match[5]) < 60 && MONTH[(match[8] ?? match[9] ?? "jan").toLowerCase()] !== undefined);
  if (times.length !== 2) return null;
  const [start, end] = times.map(([, y, m, d, hour, minute, half, dayA, monthA, monthB, dayB, next]) => {
    const h = half ? (Number(hour) % 12) + (/pm/i.test(half) ? 12 : 0) : Number(hour);
    const dated = y || dayA || dayB;
    return { dated, at: Date.UTC(Number(y ?? 2026), y ? Number(m) - 1 : MONTH[(monthA ?? monthB ?? "jan").toLowerCase()], Number(d ?? dayA ?? dayB ?? 1), h, Number(minute)) / 1000, next: Boolean(next) };
  });
  let took = end.at - start.at;
  if (!end.dated && start.dated) { const day = 86_400; took = ((end.at % day) - (start.at % day) + day) % day; }
  if (end.next || (took < 0 && !end.dated)) took = (((took % 86_400) + 86_400) % 86_400) + (end.next && took >= 86_400 ? 86_400 : 0);
  if (took < 0) return null;
  // "Due by 12:00, arrived 13:20" gives the limit as a time of day.
  const dueAt = times.findIndex(({ index }) => /\b(?:by|before|due(?: at)?|no later than|deadline(?: of| is| was)?|until|latest)\s*:?\s*$/i.test(text.slice(0, index)));
  const spans = lengths(text.replace(CLOCK, " ").replace(/\bP[1-4]\b/g, " ").replace(/\b(?:business|working|office|calendar) (?=hours?|days?)/gi, ""));
  const limit = spans[0]?.seconds;
  if (dueAt === 0 && !limit) return { service: null, uptime_pct: null, sla_target_pct: null, compliant: took === 0, period: null, answer: `${lead(took === 0, text)} SLA was ${took === 0 ? "met, exactly on time" : `breached: it came ${sayLength(took)} after the agreed time`}.` };
  const from = "from start to finish";
  if (!limit) return null;
  const down = /\b(?:down(?:time)?|outage|offline|unavailable)\b/i.test(text) && !/\b(?:respon\w*|resol\w*|restor\w*)\b/i.test(text);
  if (down) return null;
  const met = took <= limit;
  const work = /\b(?:business|working) (?:hours?|days?)\b/i.test(text);
  return { service: null, uptime_pct: null, sla_target_pct: null, compliant: met, period: null, answer: `${lead(met, text)} SLA was ${met ? "met" : "breached"}: it took ${sayLength(took)} ${from} against a limit of ${sayLength(limit)}, ${met ? `with ${sayLength(limit - took)} to spare` : `${sayLength(took - limit)} over`}.${work ? " That is by the clock. If the agreement counts business hours only, leave out nights and weekends." : ""}` };
}

// A list of times against one limit.
export function manyTimes(text) {
  if (!/\b(?:respon\w*|resol\w*|repair\w*|answer\w*|deliver\w*|repl\w*|restor\w*|fix\w*|clos\w*|took|tickets?|calls?|cases?|incidents?)\b/i.test(text) || /\b(?:down(?:time)?|outages?|offline)\b/i.test(text)) return null;
  const spans = lengths(text.replace(/,\s*(?:and\s+)?(?=\d)|\s+and\s+(?=\d)/gi, " ; "));
  if (spans.length < 3) return null;
  const words = [...text.replace(/,\s*(?:and\s+)?(?=\d)|\s+and\s+(?=\d)/gi, " ; ").matchAll(/\b(?:sla|slo|target|limit|within|against|agreed|promis\w*|allow\w*|must)\b/gi)].map(({ index }) => index);
  const loose = text.replace(/,\s*(?:and\s+)?(?=\d)|\s+and\s+(?=\d)/gi, " ; ");
  const limit = spans.find(({ at, end }) => /^\s*(?:sla|slo|limit|target|deadline|window)\b/i.test(loose.slice(end)) || /\b(?:against|within|limit (?:of|is)|sla (?:of|is)|target (?:of|is))\s+(?:an? |the |our )?$/i.test(loose.slice(0, at))) ?? [...spans].sort((a, b) => Math.min(...words.map((word) => Math.abs(word - a.at)), 999) - Math.min(...words.map((word) => Math.abs(word - b.at)), 999))[0];
  const times = spans.filter((one) => one !== limit);
  const good = times.filter(({ seconds }) => seconds <= limit.seconds).length;
  const goal = goalIn(text);
  const mean = times.reduce((sum, { seconds }) => sum + seconds, 0) / times.length;
  const met = goal === null ? good === times.length : (good / times.length) * 100 >= goal;
  return { service: null, uptime_pct: Number(((good / times.length) * 100).toFixed(4)), sla_target_pct: goal, compliant: met, period: null, answer: `${good} of ${times.length} were inside the ${sayLength(limit.seconds)} limit, which is ${percent((good / times.length) * 100)}${goal === null ? "" : ` against ${goal}%, so the SLA was ${met ? "met" : "breached"}`}. ${good < times.length ? `The longest took ${sayLength(Math.max(...times.map(({ seconds }) => seconds)))}. ` : ""}The average was ${sayLength(mean)}.` };
}

// An error rate against a success target, or a reading against a range.
export function otherFigures(text) {
  const rate = text.match(/\b(?:error|failure|loss|defect|drop|abandon\w*) rate\b[^%\d]{0,24}(\d+(?:\.\d+)?)\s*%/i) ?? text.match(/(\d+(?:\.\d+)?)\s*%\s+(?:error|failure|loss|defect|drop|abandon\w*) rate\b/i);
  if (rate) {
    const bad = Number(rate[1]);
    const goal = goalIn(text, [bad]);
    if (goal !== null) {
      const cap = goal > 50 ? 100 - goal : goal;
      const met = bad <= cap + 1e-9;
      return { service: null, uptime_pct: Number((100 - bad).toFixed(4)), sla_target_pct: goal, compliant: met, period: null, answer: `${lead(met, text)} SLA was ${met ? "met" : "breached"}. A rate of ${bad}% ${met ? "is inside" : "is over"} the ${Number(cap.toFixed(4))}% allowed${goal > 50 ? ` by a ${goal}% target, so ${Number((100 - bad).toFixed(4))}% succeeded` : ""}.` };
    }
  }
  const range = text.match(/\bbetween\s+(-?\d+(?:\.\d+)?)\s*(?:°?\s?[CF]|%|\w+)?\s+and\s+(-?\d+(?:\.\d+)?)\s*(°?\s?[CF]\b|%|[a-z]+)/i);
  if (range) {
    const [low, high] = [Number(range[1]), Number(range[2])];
    const rest = text.slice(0, range.index) + text.slice(range.index + range[0].length);
    const got = [...rest.matchAll(/(-?\d+(?:\.\d+)?)\s*°?\s?([CF]\b|%)/g)].map(([, value]) => Number(value));
    if (got.length && /[CF%]/.test(range[3])) {
      const out = got.filter((value) => value < low || value > high);
      const met = out.length === 0;
      const unit = range[3].trim();
      return { service: null, uptime_pct: null, sla_target_pct: null, compliant: met, period: null, answer: `${lead(met, text)} SLA was ${met ? "met" : "breached"}: ${met ? `every reading given (${got.join(", ")} ${unit}) is inside ${low} to ${high} ${unit}` : `the reading of ${out.join(" and ")} ${unit} is outside the agreed ${low} to ${high} ${unit}, by ${Number(Math.max(...out.map((value) => Math.max(value - high, low - value))).toFixed(2))} ${unit}`}.${met ? "" : ` ${lengths(rest)[0] ? `It lasted ${sayLength(lengths(rest)[0].seconds)}. ` : ""}Some agreements allow a short excursion, so check for a grace period.`}` };
    }
  }
  return null;
}

// A credit question that gives the steps and the uptime but no separate target.
export function creditOnly(text) {
  const steps = stepsIn(text);
  if (!steps.length) return null;
  const plain = text.replace(/\d{1,3}(?:\.\d+)?\s*%\s*(?:service\s*)?(?:credits?|refund|discount|off)?[^%\d;]{0,40}?\b(?:below|under|less than|drops? below|falls? below)\s*\d{2}(?:\.\d+)?\s*%/gi, " ");
  const all = [...plain.matchAll(/(?<![\d.])((?:[5-9]\d|100)(?:\.\d+)?)\s*(?:%|percent\b)/gi)].map(([, value]) => Number(value));
  if (all.length !== 1) return null;
  const credit = creditFor(all[0], steps);
  const bill = text.match(/([$€£₦])\s?(\d[\d,]*(?:\.\d+)?)/);
  const sum = bill && credit ? sayMoney(Math.round(num(bill[2]) * credit) / 100, { $: "USD", "€": "EUR", "£": "GBP", "₦": "NGN" }[bill[1]]) : null;
  return { service: null, uptime_pct: all[0], sla_target_pct: steps[0][0], compliant: all[0] >= steps[0][0], credit_pct: credit, period: null, answer: credit ? `A ${credit}% credit is due${sum ? `, which is ${sum} of ${bill[0]}` : ""}. Uptime of ${all[0]}% is below the ${Math.min(...steps.filter(([below]) => all[0] < below).map(([below]) => below))}% step${steps.length > 1 ? `, so the ${credit}% rate applies and not a smaller one` : ""}.` : `No credit is due. Uptime of ${all[0]}% is at or above the first step, ${steps[0][0]}%.` };
}

// Two promises held against each other, with no result for either.
export function twoPromises(text) {
  if (!/\b(?:better|stricter|tighter|stronger|higher|worse|weaker|difference|compare[ds]?|versus|vs)\b/i.test(text) || /\b(?:was|were|achiev\w*|measur\w*|record\w*|actual\w*|had|got)\b/i.test(text)) return null;
  const all = [...new Set([...text.matchAll(PERCENTS)].map(([, value]) => Number(value)))].filter((value) => value >= 90 && value <= 100);
  if (all.length !== 2) return null;
  const [high, low] = [Math.max(...all), Math.min(...all)];
  const first = /\b(?:is|are)\b[^?]*\b(?:better|stricter|tighter|stronger|higher)\b/i.test(text) ? (all[0] === high ? "Yes. " : "No. ") : "";
  const down = (value, seconds) => sayLength(seconds * (1 - value / 100));
  return { service: null, uptime_pct: null, sla_target_pct: high, compliant: null, period: null, answer: `${first}${high}% is the stricter promise: it allows ${down(high, 2_592_000)} of downtime in a 30-day month where ${low}% allows ${down(low, 2_592_000)}, about ${Number(((100 - low) / (100 - high || 1)).toPrecision(2))} times as much. Over a year that is ${down(high, 31_536_000)} against ${down(low, 31_536_000)}. Compare the exclusions and the credits too, since they decide what a breach is worth.` };
}

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const clock = (hour, minute, half) => ((Number(hour) % (half ? 12 : 24)) + (/^p/i.test(half ?? "") ? 12 : 0)) * 60 + Number(minute ?? 0);
// Two moments against a limit in working hours: nights and weekends don't count.
export function officeHours(text) {
  const limit = text.match(/\b(\d{1,3}|one|two|three|four|five|six|eight)[ -]+(?:business|working|office|support)[ -](hours?|days?)\b/i);
  if (!limit) return null;
  const TIME = "(\\d{1,2})(?:[:.](\\d\\d))?\\s*(am|pm)?";
  const frame = text.match(new RegExp(`${TIME}\\s*(?:to|-|–|until|and)\\s*${TIME}(?![\\d%]|\\s*(?:business|working|hours?|days?|minutes?))`, "i"));
  const [open, close] = frame ? [clock(frame[1], frame[2], frame[3] ?? (frame[6] && Number(frame[1]) > 6 ? "am" : undefined)), clock(frame[4], frame[5], frame[6] ?? (Number(frame[4]) < 8 ? "pm" : undefined))] : [540, 1020];
  if (close <= open) return null;
  const rest = (frame ? text.replace(frame[0], " ") : text).replace(/\bmon\w*\s*(?:to|-|–|through|until)\s*fri\w*\b/gi, " ");
  const moments = [...rest.matchAll(/\b(\d{1,2}):(\d\d)\s*(am|pm)?\b|\b(\d{1,2})\s*(am|pm)\b/gi)].map((match, i, all) => {
    const before = rest.slice(i ? all[i - 1].index + all[i - 1][0].length : 0, match.index);
    const after = rest.slice(match.index + match[0].length, all[i + 1]?.index ?? rest.length).slice(0, 24);
    const day = (part) => part.match(/\b(mon|tue|wed|thu|fri|sat|sun)(?:s|nes|rs|ur)?(?:day)?\b/gi)?.at(-1)?.slice(0, 3).toLowerCase();
    return { minute: clock(match[1] ?? match[4], match[2], match[3] ?? match[5]), day: (/^\s*(?:on\s+)?(?:the\s+)?(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)/.test(after) ? day(after.match(/^\s*(?:on\s+)?(?:the\s+)?\w+/)[0]) : undefined) ?? day(before), next: /\b(?:next|following) (?:day|morning|afternoon)\b/i.test(before + after) };
  });
  if (moments.length !== 2 || !moments[0].day) return null;
  const [start, end] = moments;
  const from = DAYS.indexOf(start.day);
  const to = end.day ? DAYS.indexOf(end.day) : from + (end.next ? 1 : 0);
  const days = to - from + (to < from || (to === from && end.minute < start.minute) ? 7 : 0);
  let took = 0;
  for (let i = 0; i <= days; i += 1) if ((from + i) % 7 < 5) took += Math.max(0, Math.min(close, i === days ? end.minute : 1440) - Math.max(open, i === 0 ? start.minute : 0));
  const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8 };
  const allowed = (words[limit[1].toLowerCase()] ?? Number(limit[1])) * (/^d/i.test(limit[2]) ? close - open : 60);
  const met = took <= allowed;
  const show = (minute) => `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, "0")}`;
  return { service: null, uptime_pct: null, sla_target_pct: null, compliant: met, period: null, answer: `${lead(met, text)} SLA was ${met ? "met" : "breached"}. It took ${sayLength(took * 60)} of working time against a limit of ${sayLength(allowed * 60)}, ${met ? `with ${sayLength((allowed - took) * 60)} to spare` : `${sayLength((took - allowed) * 60)} over`}. That counts Monday to Friday, ${show(open)} to ${show(close)}${frame ? "" : ", the usual hours, since none were given"}, and leaves out nights, weekends and any public holiday.` };
}

// Several readings in milliseconds against one limit.
export function latencies(text) {
  const all = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(?:ms|milliseconds?)\b/gi)].map((match) => ({ value: Number(match[1]), at: match.index, end: match.index + match[0].length }));
  if (all.length < 3) return null;
  const isLimit = ({ at, end }) => /\b(?:against|under|below|within|target|limit|objective|slo|sla|threshold|less than)\b[^,;.]{0,20}$/i.test(text.slice(0, at)) || /^\s*(?:sla|slo|target|limit|objective|threshold)\b/i.test(text.slice(end));
  const limit = all.find(isLimit);
  if (!limit) return null;
  const rows = all.filter((one) => one !== limit).map(({ value, at, end }, i) => ({ value, label: text.slice(end).match(/^\s*(?:in|for|on|during|at)\s+((?:week|month|day|region|zone|q)\s*\w+|[A-Z][\w-]+)/i)?.[1] ?? text.slice(0, at).match(/((?:week|month|day|region|zone)\s*\w+|[A-Z][\w-]+)\s*(?:was|had|:|=|at)?\s*$/i)?.[1] ?? `reading ${i + 1}` }));
  const [over, kept] = [rows.filter(({ value }) => value > limit.value), rows.filter(({ value }) => value <= limit.value)];
  const show = (list) => list.map(({ label, value }) => `${label} at ${value} ms`).join(", ");
  return { service: null, uptime_pct: null, sla_target_pct: null, compliant: over.length === 0, period: null, answer: over.length ? `${show(over).replace(/^\w/, (letter) => letter.toUpperCase())} missed the ${limit.value} ms limit, by ${over.map(({ value }) => `${Number((value - limit.value).toFixed(2))} ms`).join(" and ")}${kept.length ? `, while ${show(kept)} met it` : ""}.` : `All ${rows.length} met the ${limit.value} ms limit: ${show(rows)}.` };
}

export const fromCounts = (text) => latencies(text) ?? officeHours(text) ?? twoPromises(text) ?? eachOne(text) ?? onTimeInFull(text) ?? otherFigures(text) ?? clocks(text) ?? creditOnly(text) ?? shares(text) ?? manyTimes(text);

const QUARTERS = [90, 91, 92, 92];
// Leave out maintenance that the question says doesn't count, and give a quarter its real length.
export function tidied(text) {
  let said = text.replace(/\bQ([1-4])\b(?:\s+(?:of\s+)?(\d{4}))?/g, (whole, quarter, year) => (lengths(text).length ? `${whole} (over ${QUARTERS[quarter - 1] + (quarter === "1" && year && Number(year) % 4 === 0 ? 1 : 0)} days)` : whole));
  said = said.replace(/\bFebruary\b(?:\s+(\d{4}))?/gi, (whole, year) => (lengths(text).length ? `${whole} (over ${year && Number(year) % 4 === 0 ? 29 : 28} days)` : whole)).replace(/\b(?:out of (?:service|order|action)|not working|broken down|inaccessible|dark)\b/gi, "down").replace(/\b(down|offline|unavailable|outages?)\s+(for|of|lasting)\s+(\d+(?:\.\d+)?)\s+days?\b/gi, (_, state, word, days) => `${state} ${word} ${days * 24} hours`);
  const leaves = /\bmaintenance\b[^.;]*\b(?:exclud\w*|exempt\w*|not count\w*|doesn't count|don't count|not included|left out|ignored)\b|\b(?:exclud\w*|except|ignor\w*|not counting|leaving out)\b[^.;]*\bmaintenance\b/i.test(text);
  if (leaves) said = said.replace(/\b(?:(?:scheduled|planned|announced|agreed)\s+)?maintenance(?:\s+\w+){0,3}\s+\d[\d.]*\s*(?:minutes?|mins?|hours?|h)\b|\b\d[\d.]*[\s-]*(?:minutes?|mins?|hours?|h)\s+(?:of\s+|for\s+)?(?:(?:scheduled|planned|announced|agreed)\s+)?maintenance\b/gi, "maintenance");
  return { said, left: said !== text && leaves };
}

// A stated uptime beside a stated downtime that gives another figure.
export function disagree(text, { target, measured, span }) {
  const down = lengths(text).filter(({ at, end }) => /\b(?:down(?:time)?|outages?|offline|unavailable)\b/i.test(text.slice(Math.max(0, at - 30), end + 24)));
  if (down.length !== 1 || !/\b(?:but|while|yet|however|whereas|although|claims?|report\w*|says|versus|vs)\b/i.test(text)) return null;
  const real = 100 - (down[0].seconds / (span ?? 2_592_000)) * 100;
  if (real <= 0 || Math.abs(real - measured) < 0.0005) return null;
  const met = real >= target;
  return { uptime_pct: Number(real.toFixed(4)), sla_target_pct: target, compliant: met, answer: `The two figures don't agree. ${sayLength(down[0].seconds)} of downtime ${span ? "in that period" : "in a 30-day month"} is ${percent(real)} uptime, not ${measured}%. By the downtime the ${target}% SLA was ${met ? "still met" : "breached"}, while the stated ${measured}% would ${measured >= target ? "meet" : "miss"} it. Ask for the log behind the stated figure: the usual reasons are excluded maintenance, a different period or partial outages that weren't counted.` };
}

// A percentage that measures something other than time up has no downtime to work out.
export function plainRate(text, { target, measured }) {
  if (target === null || measured === null || /\b(?:up-?time|availab\w*|down(?:time)?|outages?|offline)\b/i.test(text)) return null;
  const thing = text.match(/\b((?:[a-z-]+\s+)?(?:accuracy|fill rate|satisfaction|csat|resolution|on-?time \w+|quality|completion|delivery|pick(?:ing)?|yield|response rate|answer rate|success rate|compliance|coverage|occupancy|punctuality|performance))\b/i)?.[1];
  if (!thing) return null;
  const met = measured >= target;
  return { service: null, uptime_pct: measured, sla_target_pct: target, compliant: met, period: null, answer: `${lead(met, text)} SLA was ${met ? "met" : "breached"}. The ${thing.toLowerCase()} figure was ${measured}% against a target of ${target}%, ${Number(Math.abs(measured - target).toFixed(3))} points ${met ? "above" : "below"} it.` };
}
