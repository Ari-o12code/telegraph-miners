import { lengths, sayLength } from "../../lib/duration.js";

const PERIOD = /\b(?:in|over|per|during|within|for|of|a|each|every|this|last|past)\s+(?:the\s+)?(?:last\s+|past\s+|whole\s+)?(?:(\d+)[\s-]*)?(day|week|month|quarter|year)s?\b/i;
const NAMED = [[/\b(?:yearly|annual(?:ly)?)\b/i, 31_536_000], [/\bquarterly\b/i, 7_776_000], [/\bmonthly\b/i, 2_592_000], [/\bweekly\b/i, 604_800], [/\bdaily\b/i, 86_400], [/\b(?:january|march|may|july|august|october|december)\b/i, 2_678_400], [/\b(?:april|june|september|november)\b/i, 2_592_000]];
const SPAN = { day: 86_400, week: 604_800, month: 2_592_000, quarter: 7_776_000, year: 31_536_000 };
const DOWN = /\b(?:down(?:time)?|outages?|offline|unavailable|unreachable|failed)\b/i;
const CHECKS = [
  /(\d[\d,]*)\s+(?:of|out of)\s+(?:the\s+)?(\d[\d,]*)\s+(?:\w+\s+){0,3}(?:checks?|pings?|probes?|requests?|polls?|samples?)\b/i,
  /(\d[\d,]*)\s*\/\s*(\d[\d,]*)\s+(?:\w+\s+){0,3}(?:checks?|pings?|probes?|requests?|polls?|samples?)\b/i,
];
const OF_ALL = /\bout of (?:the )?(\d[\d,]*)\s+(?:\w+\s+){0,2}(?:checks?|pings?|probes?|requests?|polls?|samples?)\b,?\s+(\d[\d,]*)\s+/i;
const SPANS = /\b(?:last|past|previous|in|over|per|during|within|out of|across|every)\s+(?:(?:a|an|the|last|past|whole|full|total|of)\s+)*$/i;
const NINES = { two: 99, three: 99.9, four: 99.99, five: 99.999, six: 99.9999 };
const FAIL = /\b(?:fail\w*|errors?|timed out|time-?outs?|down|unanswered|lost|missed|5xx)\b/i;
const num = (text) => Number(text.replaceAll(",", ""));
export const percent = (value) => `${Number(value.toFixed(value > 99.99 && value < 100 ? 5 : value > 99 ? 4 : 2))}%`;

export function periodOf(text) {
  const match = text.match(PERIOD);
  if (match) return Number(match[1] ?? 1) * SPAN[match[2].toLowerCase()];
  return NAMED.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

// Targets such as 99.9% in the text.
export const targetsIn = (text) => [...text.matchAll(/(?<![\d.])((?:9\d|100)(?:\.\d+)?)\s*(?:%|percent)/gi)].map(([, value]) => Number(value));

function against(uptime, text) {
  const target = targetsIn(text).find((value) => Math.abs(value - uptime) > 1e-9 || /\b(?:sla|slo|target|meet|promise|guarantee)/i.test(text));
  if (!target) return { lead: "", tail: "", target: null, met: null };
  const met = uptime >= target;
  const broken = /\b(?:breach\w*|violat\w*|miss(?:ed)?|below|fail(?:ed)? to meet|break|broken|broke)\b/i.test(text);
  return { lead: /\?|\b(?:did|does|is|was|whether)\b/i.test(text) ? `${met === broken ? "No" : "Yes"}, ` : "", tail: ` That ${met ? "meets" : "misses"} the ${target}% target.`, target, met };
}

const result = (uptime, sum, text, down = null) => {
  const { lead, tail, target, met } = against(uptime, text);
  return {
    up: null, status: "calculated", uptime_pct: Number(uptime.toFixed(5)), downtime_minutes: down === null ? null : Number((down / 60).toFixed(3)), target_pct: target, target_met: met,
    answer: `${lead}${lead ? "uptime was" : "Uptime was"} ${percent(uptime)}.${tail} ${sum}`,
  };
};

// Answer a question that brings its own figures: checks passed, time down, or a target to turn into minutes.
export function workOut(text) {
  for (const pattern of CHECKS) {
    const match = text.match(pattern);
    if (!match || num(match[2]) === 0 || num(match[1]) > num(match[2])) continue;
    const around = text.slice(Math.max(0, match.index - 25), match.index + match[0].length + 30);
    const [part, all] = [num(match[1]), num(match[2])];
    const good = FAIL.test(around) ? all - part : part;
    return result((good / all) * 100, `${good.toLocaleString("en")} of ${all.toLocaleString("en")} checks passed.`, text);
  }
  const turned = text.match(OF_ALL);
  if (turned && num(turned[1]) >= num(turned[2]) && num(turned[1]) > 0) return workOut(`${turned[2]} of ${turned[1]} checks ${FAIL.test(text.slice(turned.index)) ? "failed" : "passed"}. ${targetsIn(text).map((value) => `Did it meet the ${value}% target?`).join(" ")}`);
  const mentions = lengths(text);
  const upFor = /\b(?:up|online|available|running|responding|reachable)\b/i.test(text) && /\bout of\b|\bof (?:the )?(?:last |past )?\d/i.test(text) && !DOWN.test(text);
  if (upFor && mentions.length === 2 && mentions[0].seconds <= mentions[1].seconds) return result((mentions[0].seconds / mentions[1].seconds) * 100, `It was up ${sayLength(mentions[0].seconds)} of ${sayLength(mentions[1].seconds)}.`, text, mentions[1].seconds - mentions[0].seconds);
  const spans = mentions.filter(({ at }) => SPANS.test(text.slice(Math.max(0, at - 30), at)));
  const outages = DOWN.test(text) ? mentions.filter((mention) => !spans.includes(mention)) : [];
  const period = periodOf(text);
  const span = Math.max(0, ...spans.map(({ seconds }) => seconds)) || period;
  const lost = outages.reduce((sum, { seconds }) => sum + seconds, 0);
  if (span && lost > 0 && lost <= span) return result((1 - lost / span) * 100, `It was down ${sayLength(lost)} in ${sayLength(span)}.`, text, lost);
  const nines = text.match(/\b(two|three|four|five|six)[\s-]+(?:9s|nines?)\b/i)?.[1];
  const target = targetsIn(text)[0] ?? NINES[nines?.toLowerCase()];
  if (target && /\b(?:how (?:much|long|many)|allow\w*|budget|permit\w*|mean|equal|translate)\b/i.test(text)) {
    const span = period ?? 2_592_000;
    const lost = span * (1 - target / 100);
    return { up: null, status: "calculated", uptime_pct: target, downtime_minutes: Number((lost / 60).toFixed(3)), target_pct: target, target_met: null, answer: `${target}% uptime allows ${sayLength(lost)} of downtime in ${sayLength(span)}.${period ? "" : ` Over a year that is ${sayLength(31_536_000 * (1 - target / 100))}.`}` };
  }
  return null;
}
