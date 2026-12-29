const UNITS = { s: 1, sec: 1, second: 1, m: 60, min: 60, minute: 60, h: 3600, hr: 3600, hour: 3600, d: 86_400, day: 86_400, w: 604_800, wk: 604_800, week: 604_800, month: 2_592_000, quarter: 7_776_000, y: 31_536_000, yr: 31_536_000, year: 31_536_000 };
const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10, twelve: 12, thirty: 30, half: 0.5 };
const LENGTH = /(?<![\w.])(\d[\d,]*(?:\.\d+)?(?=[\s-]*[a-z])|(?:a|an|one|two|three|four|five|six|seven|ten|twelve|thirty|half)(?=[\s-]))[\s-]*(?:an?\s+)?(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|wks?|w|months?|quarters?|years?|yrs?|y)\b/gi;

// Every length of time in a text, in seconds, with "1 hour and 20 minutes" read as one.
export function lengths(text) {
  const found = [];
  for (const match of text.matchAll(LENGTH)) {
    const count = WORDS[match[1].toLowerCase()] ?? Number(match[1].replaceAll(",", ""));
    const unit = match[2].toLowerCase();
    const seconds = count * (UNITS[unit] ?? UNITS[unit.replace(/s$/, "")]);
    const last = found.at(-1);
    if (last && seconds < last.seconds && /^[\s,]*(?:and)?\s*$/i.test(text.slice(last.end, match.index))) Object.assign(last, { seconds: last.seconds + seconds, end: match.index + match[0].length });
    else found.push({ seconds, at: match.index, end: match.index + match[0].length });
  }
  return found;
}

const round = (value) => Math.round(value * 10) / 10;
export function sayLength(seconds) {
  if (seconds < 120) return `${round(seconds)} seconds`;
  if (seconds < 7200) return `${round(seconds / 60)} minutes`;
  if (seconds < 172_800 || (seconds % 86_400 !== 0 && seconds < 7_776_000)) return `${round(seconds / 3600)} hours`;
  return `${round(seconds / 86_400)} days`;
}
