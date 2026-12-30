import { lengths, sayLength } from "../../lib/duration.js";
import { sayMoney } from "../../lib/money.js";
import { disagree, fromCounts, plainRate, tidied } from "./counts.js";
import { percent, periodOf, workOut } from "../uptime/sums.js";

const TARGET = /\b(?:sla|slo|targets?|commit\w*|promis\w*|guarante\w*|agreed|contract\w*|requir\w*|must|at least|threshold|minimum|standard|obligation|goal)\b/i;
const MEASURED = /\b(?:actual\w*|achiev\w*|measur\w*|deliver\w*|record\w*|report\w*|was|were|had|reached|came|hit|observed|showed|logged|got|ran|stood|availability of|uptime of|managed|falls? to|fell to|drops? to|dropped to|dips? to|at only)\b/i;
const PERCENT = /(?<![\d.])((?:[5-9]\d|100)(?:\.\d+)?)\s*(?:%|percent\b)/gi;
const LIMIT = `${TARGET.source}|\\b(?:within|under|below|less than|limit|max\\w*|at most|no more than)\\b`;
const near = (text, at, pattern) => { const before = text.slice(0, at).match(/[^.;!?\n]*$/)[0].slice(-60); const hits = [...before.matchAll(new RegExp(pattern, "gi"))]; const after = text.slice(at).slice(0, 34); const next = after.match(new RegExp(pattern, "i")); return Math.min(hits.length ? before.length - hits.at(-1).index : 99, next ? next.index + 4 : 99); };

// Credit steps written in the question: "10% credit below 99.9%, 25% below 99%".
export function stepsIn(text) {
  const steps = [];
  for (const [, credit, below] of text.matchAll(/(\d{1,3}(?:\.\d+)?)\s*%\s*(?:service\s*)?(?:credits?|refund|discount|off)?[^%\d;]{0,40}?\b(?:below|under|less than|drops? below|falls? below)\s*(\d{2}(?:\.\d+)?)\s*%/gi)) steps.push([Number(below), Number(credit)]);
  if (!steps.length) for (const [, below, credit] of text.matchAll(/\b(?:below|under|less than)\s*(\d{2}(?:\.\d+)?)\s*%[^%;]{0,30}?(\d{1,3}(?:\.\d+)?)\s*%/gi)) steps.push([Number(below), Number(credit)]);
  return steps.filter(([below, credit]) => below >= 50 && credit <= 100).sort((a, b) => b[0] - a[0]);
}
export const creditFor = (uptime, steps) => steps.filter(([below]) => uptime < below).reduce((most, [, credit]) => Math.max(most, credit), 0);
const billIn = (text) => { const found = text.match(/(?:([$€£₦])\s?(\d[\d,]*(?:\.\d+)?)(k)?)/i); return found ? { currency: { $: "USD", "€": "EUR", "£": "GBP", "₦": "NGN" }[found[1]], amount: Number(found[2].replaceAll(",", "")) * (found[3] ? 1000 : 1) } : null; };

// The two figures of a question that gives both.
export function figures(text, steps) {
  const plain = steps.length ? text.replace(/\d{1,3}(?:\.\d+)?\s*%\s*(?:service\s*)?(?:credits?|refund|discount|off)?[^%\d;]{0,40}?\b(?:below|under|less than|drops? below|falls? below)\s*\d{2}(?:\.\d+)?\s*%/gi, " ") : text;
  const all = [...plain.matchAll(PERCENT)].filter(({ index }) => !/^\s*(?:service )?(?:credits?|refund|of (?:the |our )?(?:tickets|requests|calls|bill|fee|orders|incidents))/i.test(plain.slice(index).replace(/^[\d.]+\s*(?:%|percent)/, ""))).map((match) => ({ value: Number(match[1]), target: near(plain, match.index, TARGET.source), measured: near(plain, match.index, MEASURED.source) }));
  if (all.length < 2) return { target: all[0] && all[0].target <= all[0].measured ? all[0].value : null, measured: all[0] && all[0].measured < all[0].target ? all[0].value : null, lone: all[0]?.value ?? null };
  const aim = [...all].sort((a, b) => (a.target - a.measured) - (b.target - b.measured))[0];
  return { target: aim.value, measured: all.find((one) => one !== aim).value, lone: null };
}

const BROKEN = /\b(?:breach\w*|violat\w*|miss(?:ed)?|broken?|broke|fail(?:ed)?|non-?complian\w*|out of compliance|fall short|fell short)\b/i;
// Yes or no, when the question takes one.
export function leadFor(met, text) {
  const asked = text.match(/[^.!?\n]*\?/g)?.at(-1) ?? (/\b(?:check|verify|confirm) (?:whether|if)\b/i.test(text) ? text : "");
  if (!asked || /^\W*(?:what|how|which|when|who)\b/i.test(asked) || /\bhow (?:much|many|long|far)\b/i.test(asked)) return "";
  if (/\b(?:penalt\w*|credits?|refunds?|compensation|owed?|entitled|due|claim)\b/i.test(asked) && !/\b(?:met|meet|comply|compliant|kept)\b/i.test(asked)) return met ? "No, " : "Yes, ";
  if (/\bor\b/i.test(asked) && BROKEN.test(asked) && /\b(?:met|meet\w*|compli\w+|kept|pass\w*|within)\b/i.test(asked.replace(/non-?complian\w*/gi, ""))) return "";
  return met !== BROKEN.test(asked) ? "Yes, " : "No, ";
}

export function verdict({ uptime, target, steps, text, span, service = null, period = null, note = "", counted = false }) {
  const met = uptime >= target;
  const credit = met ? 0 : creditFor(uptime, steps);
  const bill = billIn(text);
  const amount = `${credit}%${bill ? `, or ${sayMoney(Math.round(bill.amount * credit) / 100, bill.currency)} of ${sayMoney(bill.amount, bill.currency)}` : ""}`;
  const due = /\b(?:what|how much|which)\b[^?]*\b(?:credit|refund|owed?|due)\b/i.test(text) && (met || credit) ? (met ? "No credit is due. " : `A credit of ${amount} is due. `) : "";
  const lead = due ? "" : leadFor(met, text);
  const seconds = span ?? 2_592_000;
  const lost = seconds * (1 - uptime / 100);
  const allowed = seconds * (1 - target / 100);
  return {
    service, uptime_pct: Number(uptime.toFixed(5)), sla_target_pct: target, compliant: met, period, credit_pct: steps.length || met ? credit : null, downtime_minutes: Number((lost / 60).toFixed(2)), allowed_downtime_minutes: Number((allowed / 60).toFixed(2)),
    answer: `${due}${lead}${lead ? "the" : "The"} SLA was ${met ? "met" : "breached"}. Uptime was ${percent(uptime)} against a target of ${target}%${counted ? "." : `: ${sayLength(lost)} down${span ? "" : " in a 30-day month"} where ${sayLength(allowed)} is allowed, ${met ? `which leaves ${sayLength(allowed - lost)}` : `so it went over by ${sayLength(lost - allowed)}`}.`}${!met && credit && !due ? ` The credit for that level is ${amount}.` : !met && steps.length && !credit ? " No credit step covers that level." : ""}${note}`,
  };
}

// Promises about speed of work rather than uptime: a limit, and what it took.
function timeliness(text) {
  const share = text.match(/(\d{1,3}(?:\.\d+)?)\s*%\s*of\s+(?:all\s+|the\s+)?([a-z][a-z -]{2,30}?)\s+(?:\w+\s+){0,4}(?:within|in under|under|inside|on time)/i);
  const counts = text.match(/(\d[\d,]*)\s+(?:of|out of)\s+(?:the\s+|its\s+|our\s+)?(\d[\d,]*)/i);
  if (share && counts) {
    const [good, all] = [counts[1], counts[2]].map((one) => Number(one.replaceAll(",", "")));
    const late = /\b(?:late|missed|breached|failed|over)\b/i.test(text.slice(counts.index, counts.index + 90)) && !/\b(?:on time|within|met|answered|resolved)\b/i.test(text.slice(counts.index, counts.index + 70));
    const reached = ((late ? all - good : good) / all) * 100;
    const target = Number(share[1]);
    if (all > 0 && good <= all) return { target, reached, met: reached >= target, say: `${late ? all - good : good} of ${all} ${share[2].trim()} were on time, which is ${percent(reached)} against ${target}%` };
  }
  const rate = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(ms|milliseconds?)\b/gi)].map(([, value]) => Number(value));
  if (rate.length === 2 && /\b(?:latency|response time|p\d\d|respond)/i.test(text)) {
    const first = text.search(/\d+(?:\.\d+)?\s*(?:ms|milliseconds?)\b/i);
    const second = first + 3 + text.slice(first + 3).search(/\d+(?:\.\d+)?\s*(?:ms|milliseconds?)\b/i);
    const [limit, took] = near(text, first, LIMIT) <= Math.min(near(text, second, LIMIT), 90) ? rate : [rate[1], rate[0]];
    return { target: null, reached: null, met: took <= limit, say: `it measured ${took} ms against a limit of ${limit} ms${took > limit ? `, ${Math.round((took / limit - 1) * 1000) / 10}% over` : ""}` };
  }
  const spans = lengths(text);
  if (spans.length === 2 && /\b(?:respon\w*|resol\w*|answer\w*|repl\w*|restor\w*|deliver\w*|acknowledg\w*|fix\w*|clos\w*)\b/i.test(text) && !/\b(?:down(?:time)?|outages?|offline|unavailable)\b/i.test(text)) {
    const [limit, took] = near(text, spans[0].at, LIMIT) <= near(text, spans[1].at, LIMIT) ? spans : [spans[1], spans[0]];
    return { target: null, reached: null, met: took.seconds <= limit.seconds, say: `it took ${sayLength(took.seconds)} against a limit of ${sayLength(limit.seconds)}${took.seconds > limit.seconds ? `, ${sayLength(took.seconds - limit.seconds)} over` : ""}` };
  }
  return null;
}

// Answer a question that brings its own figures. Null when it brings none.
export function fromFigures(given, { target: own = null, steps: listed = [], service = null, period = null } = {}) {
  const { said: text, left } = tidied(given);
  const counted = fromCounts(text);
  if (counted) return { ...counted, service: service ?? counted.service, period: period ?? counted.period };
  const written = stepsIn(text);
  const steps = written.length ? written : listed;
  const { target, measured, lone } = figures(text, written);
  const span = periodOf(text);
  const other = plainRate(text, { target, measured });
  if (other) return { ...other, service, period };
  const clash = target !== null && measured !== null ? disagree(text, { target, measured, span }) : null;
  if (clash) return { ...clash, service, period };
  if (target !== null && measured !== null) return verdict({ uptime: measured, target, steps, text, span, service, period });
  const quick = timeliness(text);
  if (quick) return { service, uptime_pct: quick.reached === null ? null : Number(quick.reached.toFixed(4)), sla_target_pct: quick.target, compliant: quick.met, period, answer: `${leadFor(quick.met, text)}${leadFor(quick.met, text) ? "the" : "The"} SLA was ${quick.met ? "met" : "breached"}: ${quick.say}.` };
  // "Outages of 12, 9 and 25 minutes" gives each figure its unit.
  const spread = text.replace(/(%|percent)( uptime| availability)? (?:a|per|each|every) (day|week|month|quarter|year)\b/gi, "$1$2 over a $3").replace(/((?:\d+(?:\.\d+)?,\s*)*\d+(?:\.\d+)?,?\s+(?:and|plus)\s+)(\d+(?:\.\d+)?)\s*[- ]?(minutes?|mins?|hours?|seconds?)\b/gi, (_, front, last, unit) => `${front.replace(/\d+(?:\.\d+)?(?=\s*(?:,|and|plus))/g, (one) => `${one} ${unit}`)}${last} ${unit}`);
  const sums = workOut(spread);
  if (sums && / allows /.test(sums.answer)) return { service, uptime_pct: null, sla_target_pct: sums.target_pct, compliant: null, period, allowed_downtime_minutes: sums.downtime_minutes, answer: sums.answer };
  if (sums) { const aim = target ?? lone ?? own; if (aim) return verdict({ uptime: sums.uptime_pct, target: aim, steps, text, span, service, period, counted: sums.downtime_minutes === null, note: left ? " The maintenance is left out, as you said." : sums.downtime_minutes === null ? ` ${sums.answer.split(". ").at(-1)}` : "" }); return { service, uptime_pct: sums.uptime_pct, sla_target_pct: null, compliant: null, period, answer: `${sums.answer} Give the promised uptime to say whether that keeps the SLA.` }; }
  if (own && (measured ?? lone) !== null && (measured !== null || (lone !== own && MEASURED.test(text)))) return verdict({ uptime: measured ?? lone, target: own, steps, text, span, service, period, note: ` The target is ${service}'s published one.` });
  return null;
}
