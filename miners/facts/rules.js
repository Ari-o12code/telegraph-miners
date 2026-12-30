import { countriesIn as findCountries } from "../../lib/countries.js";

const SMALL = /^(?:the|and|for|its|has|have|had|was|were|are|been|with|from|that|this|than|into|about|also|which|they|their|there|here|very|botanically|speaking|actually|really|true|claim)$/;
const stems = (text) => [...new Set((text.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? []).filter((word) => !SMALL.test(word)).map((word) => word.replace(/(?:ies|ing|ed|es|s|y)$/, "")))];
const share = (words, line) => { const low = line.toLowerCase(); return words.length ? words.filter((word) => low.includes(word)).length / words.length : 0; };
const lines = (text) => text.split(/(?<!\b(?:Dr|Mr|Mrs|St|vs|No|[A-Z]))(?<=[.!?]["')\]]*)\s+(?=["'(]?[\p{Lu}\d])/u).map((line) => line.trim()).filter((line) => line.length > 20);
const year = (text) => text.match(/\b(?:1\d|20)\d\d\b/g) ?? [];
const MYTH = /\b(?:myth|misconception|hoax|urban legend|conspiracy theory|pseudoscien\w+|debunked)\b/i;
const SWEEPING = /\b(?:only|never|always|all|every|none|no|not|first|more than|less than|so)\b/i;

// A verdict that one line of an article settles by itself: a myth by name, a year, a place, or what a thing is.
// Null when no line does, since a guess is worse than saying so.
export function settle(claim, pages) {
  const [top] = pages;
  if (!top) return null;
  const words = stems(claim);
  const opening = lines(top.text);
  const say = (verdict, line) => ({ verdict, why: `Wikipedia's "${top.title}" says: ${line}`, page: top });
  if (MYTH.test(`${top.title} ${opening[0] ?? ""}`) && share(stems(top.title.replace(MYTH, "")), claim) >= 0.5 && !MYTH.test(claim)) return say("false", opening[0]);
  const [said, ...more] = year(claim);
  if (said && !more.length) {
    const event = claim.match(/\b(born|died|dead)\b/i)?.[1]?.toLowerCase();
    const date = event && top.facts?.match(event === "born" ? /\bbirth date: ([^;]+)/ : /\bdeath date: ([^;]+)/)?.[1];
    if (date && year(date).length) return say(year(date)[0] === said ? "true" : "false", `${top.title} ${event === "born" ? "was born" : "died"} in ${year(date)[0]}.`);
    const rest = words.filter((word) => word !== said);
    const fits = [...opening, ...(top.passages ?? []).flatMap(lines)].map((line) => ({ line, share: share(rest, `${top.title} ${line}`), years: year(line) })).filter(({ years }) => years.length).sort((a, b) => b.share - a.share);
    const same = fits.find((one) => one.years.includes(said) && one.share >= 0.75);
    const country = findCountries(claim).filter((one) => !findCountries(top.title).includes(one));
    if (same && !country.some((one) => !findCountries(same.line).includes(one))) return say("true", same.line);
    return null;
  }
  const [, subject, , rest] = claim.match(/^(.{2,60}?)\s+(is|are|was|were)\s+(.{3,120}?)[.!]?$/i) ?? [];
  if (!rest || SWEEPING.test(rest) || share(stems(subject), top.title) < 0.5) return null;
  const about = opening.slice(0, 3);
  const place = /^(?:located |situated |found )?in\s/i.test(rest) ? findCountries(rest) : [];
  if (place.length === 1) {
    const named = [...new Set(about.flatMap((line) => findCountries(line)))];
    if (named.includes(place[0])) return say("true", about.find((line) => findCountries(line).includes(place[0])));
    return named.length ? say("false", about.find((line) => findCountries(line).length)) : null;
  }
  const holds = about.find((line) => share(stems(rest), line.replace(/\b(?:second|third|fourth|fifth)[- ]\w+est\b/gi, " ")) === 1 && !/\b(?:not|never|formerly|former)\b/i.test(line));
  return holds ? say("true", holds) : null;
}
