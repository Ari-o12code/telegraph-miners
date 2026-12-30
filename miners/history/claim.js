import { findDates } from "../../lib/dates.js";

const NUMBER = "([-+]?\\d{1,4}(?:\\.\\d+)?)";
const SCALE = "(?:°|º|deg(?:rees?)?\\.?)? ?(celsius|centigrade|fahrenheit|c|f)\\b|°|º|deg(?:rees?)?\\b";
const HIGH = "highs?|max(?:imum|ima)?|daytime|hottest|warmest|peak(?:ed|ing)?|top(?:ped|ping)?";
const LOW = "lows?|min(?:imum|ima)?|overnight|nighttime|coldest|coolest|bottom";
const MEAN = "mean|average";
const RAIN = "rain(?:fall)?|precip(?:itation)?|showers?|wet";
const SPEAKS_OF_ONE = /forecast|predict|project|expect|outlook|promis|suppos|verif|verdict|score|bias|error|came? true|call(?:ed|ing)? for|\bcall\b|\bsaid\b|claim|accura|how (?:far|close)/i;
const toC = (value, unit) => (unit?.[0] === "f" ? (value - 32) / 1.8 : value);
const MM = { mm: 1, millimetres: 1, millimeters: 1, millimetre: 1, millimeter: 1, cm: 10, in: 25.4, inch: 25.4, inches: 25.4, '"': 25.4 };
const KMH = { "km/h": 1, kmh: 1, kph: 1, mph: 1.609344, "m/s": 3.6, kt: 1.852, kts: 1.852, knots: 1.852 };
const LENGTH = "(mm|millimet(?:re|er)s?|cm|in(?:ch(?:es)?)?|\")(?![a-z])";
const last = (text, words) => { const found = [...text.matchAll(new RegExp(`\\b(?:${words})\\b`, "g"))]; return found.length ? found.at(-1).index : -1; };
const first = (text, words) => { const found = text.search(new RegExp(`\\b(?:${words})\\b`)); return found < 0 ? Infinity : found; };

// Which figure a number is, from the nearest word before it, then the nearest after it.
function roleOf(before, after) {
  const ahead = before.split(/[,;()]|\band\b/).at(-1);
  const nearest = [["high", last(ahead, HIGH)], ["low", last(ahead, LOW)], ["mean", last(ahead, MEAN)]].sort((a, b) => b[1] - a[1])[0];
  if (nearest[1] >= 0) return nearest[0];
  const behind = after.split(/[,;()]|\band\b/)[0].slice(0, 40);
  const next = [["high", first(behind, HIGH)], ["low", first(behind, LOW)], ["mean", first(behind, MEAN)]].sort((a, b) => a[1] - b[1])[0];
  return next[1] < Infinity ? next[0] : null;
}

// How close a forecast has to be, when the question says.
function readRule(input) {
  const rule = {};
  let text = input;
  const take = (pattern, read) => { text = text.replace(new RegExp(pattern, "g"), (...parts) => { read(parts); return " , "; }); };
  const margin = "(?:±|\\+/-|\\+-|plus or minus|(?:to )?within|tolerances?(?: of| is|:)?|margin(?: of| is|:)?|no more than|at most|up to|allow(?:ing|ance of)?)";
  take(`${margin}\\s*(?:±|\\+/-|a |an )?\\s*${NUMBER} ?(?:${SCALE})(?: either way| of error| tolerance)?`, ([, value, unit]) => { rule.temp ??= Math.abs(Number(value)) / (unit?.[0] === "f" ? 1.8 : 1); });
  take(`${NUMBER} ?(?:${SCALE}) (?:tolerance|margin|either way)`, ([, value, unit]) => { rule.temp ??= Math.abs(Number(value)) / (unit?.[0] === "f" ? 1.8 : 1); });
  take(`(?:wet|dry|rain|no-rain|threshold|cut-?off)[^.;,\\d]{0,40}?\\b(?:at|threshold(?: of)?|cut-?off(?: of)?|from|>=|≥)\\s*${NUMBER} ?${LENGTH}`, ([, value, unit]) => { rule.wetAt ??= Number(value) * MM[unit]; });
  take(`${NUMBER} ?${LENGTH} (?:threshold|cut-?off)`, ([, value, unit]) => { rule.wetAt ??= Number(value) * MM[unit]; });
  take(`${margin}\\s*${NUMBER} ?${LENGTH}`, ([, value, unit]) => { rule.rain ??= Math.abs(Number(value)) * MM[unit]; });
  const speed = "(km/h|kmh|kph|mph|m/s|kts?|knots)";
  const close = "(?:±|\\+/-|\\+-|plus or minus|within|(?:tolerance|margin)(?: of| is|:)?)";
  take(`(gusts?)[^.;,\\d]{0,30}?${close}\\s*${NUMBER} ?${speed}`, ([, , value, unit]) => { rule.gust ??= Math.abs(Number(value)) * KMH[unit]; });
  take(`${close}\\s*${NUMBER} ?${speed}`, ([, value, unit]) => { rule.wind ??= Math.abs(Number(value)) * KMH[unit]; });
  rule.none = /\b(?:don'?t|do not|never|without|no need to|avoid)\b[^.;]{0,40}\b(?:tolerance|threshold|pass|verdict|rule)/.test(input);
  return { rule, text };
}

const OBSERVED = /\b(?:for reference|observed|actual(?:ly)?|recorded|measured|observations?(?: were| was|:))(?=[^;?]*\d)(?:(?!\.(?:\s|$)|[;?]).)*/g;

// Each figure in a piece of text, by what it measures.
function figures(text, fahrenheit) {
  const claim = {};
  let left = text;
  const take = (pattern, read) => { left = left.replace(new RegExp(pattern, "g"), (...parts) => (read(parts, left.slice(0, parts.at(-2)), left.slice(parts.at(-2) + parts[0].length)) === false ? parts[0] : " ".repeat(parts[0].length))); };

  take(`${NUMBER} ?(km/h|kmh|kph|mph|m/s|kts?|knots)`, ([, value, unit], before, after) => {
    claim[/gust/.test(before.slice(-30) + after.slice(0, 12)) ? "gust" : "wind"] ??= Number(value) * KMH[unit];
  });
  take(`${NUMBER} ?${LENGTH}`, ([, value, unit], before, after) => {
    if (/^\s*(?:of )?(?:fresh )?snow/.test(after)) return;
    claim.rain ??= Number(value) * MM[unit];
  });
  // A limit: "above 40 degrees", "stay below 0 °C".
  take(`\\b(above|over|more than|at least|exceed(?:ed|ing|s)?|hotter than|warmer than|below|under|less than|at most|colder than|cooler than) ${NUMBER} ?(?:${SCALE})`, ([, word, value, unit], before, after) => {
    const over = /^(?:above|over|more|at least|exceed|hotter|warmer)/.test(word);
    claim.limit ??= { name: roleOf(before, after) ?? (over || /\bstay|\bremain/.test(before.slice(-25)) ? "high" : "low"), over, at: toC(Number(value), unit ?? "c") };
  });
  take(`${NUMBER} ?(?:${SCALE}),? or (more|above|higher|hotter|warmer|over|less|below|lower|colder|cooler|under)\\b`, ([, value, unit, word], before, after) => {
    const over = /^(?:more|above|higher|hotter|warmer|over)/.test(word);
    claim.limit ??= { name: roleOf(before, after) ?? (over ? "high" : "low"), over, at: toC(Number(value), unit ?? "c") };
  });
  // Two figures together: "31/24 °C", "between 12 and 25 °C", "12 to 25 °C".
  const pair = left.match(new RegExp(`${NUMBER} ?(?:${SCALE})? ?(?:/|to|-|and) ?${NUMBER} ?(?:${SCALE})`));
  if (pair && !new RegExp(`\\b(?:${HIGH}|${LOW})\\b`).test(left.slice(pair.index, pair.index + pair[0].length))) {
    const unit = pair[4] ?? pair[2];
    const two = [pair[1], pair[3]].map((value) => toC(Number(value), unit));
    claim.high = Math.max(...two);
    claim.low = Math.min(...two);
    left = left.replace(pair[0], " ");
  }
  const scale = (unit) => unit ?? (fahrenheit ? "f" : "c");
  const loose = [];
  take(`${NUMBER} ?(?:${SCALE})`, ([, value, unit], before, after) => {
    const role = roleOf(before, after);
    if (role) claim[role] ??= toC(Number(value), scale(unit));
    else loose.push(toC(Number(value), scale(unit)));
  });
  take(`\\b(${HIGH}|${LOW})(?: temperatures?)?(?: (?:of|near|around|about|at|was|is|reaching|to|in the))?:? ${NUMBER}(?!\\d|[.:]\\d)`, ([, word, value]) => { claim[new RegExp(`^(?:${HIGH})$`).test(word) ? "high" : "low"] ??= toC(Number(value), scale()); });
  take(`\\b(?:${RAIN})(?: (?:of|was|at))?:? ${NUMBER}(?!\\d|[.:]\\d| ?[°%])`, ([, value]) => { claim.rain ??= Number(value); });
  if (loose.length === 2 && claim.high === undefined && claim.low === undefined) Object.assign(claim, { high: Math.max(...loose), low: Math.min(...loose) });
  else if (loose.length > 0) claim.high ??= loose[0];

  if (claim.rain === undefined) {
    const said = "(?:forecast|predicted|expected|call(?:ed|ing|s)? for|promised|showed|said|outlook|projected)";
    if (new RegExp(`\\b(?:no|without|zero) (?:${RAIN})\\b|\\brain-free\\b|(?:\\b(?:a|stay|be|was|is|and|${said}|${said} a)|,) dry\\b(?! at)`).test(left)) claim.wet = false;
    else if (new RegExp(`\\b${said}(?: of| that)? (?:some |heavy |light |moderate |scattered )?(?:${RAIN}|(?:thunder)?storms?)\\b(?! (?:total|amount|fell|sum))`).test(left)) claim.wet = true;
    else if ((claim.high ?? claim.low) !== undefined && new RegExp(`(?:\\band|\\bwith|,) (?:some |heavy |light |moderate |scattered )?(?:${RAIN}|(?:thunder)?storms?)\\b(?! (?:total|amount|fell|sum|did|was|were))\\s*(?:[.,;?]|on\\b|for\\b|in\\b|$)`).test(left)) claim.wet = true;
  }
  return claim;
}

// The forecast a question states, so that it can be held against the record.
export function readClaim(question) {
  if (!SPEAKS_OF_ONE.test(question)) return null;
  const plain = question.replace(/[−–—]/g, "-").replace(/(?<!or )\bminus (?=\d)/gi, "-")
    .replace(/\b(?:t_?max|temp(?:erature)?(?:_2m)?_max(?:_c)?)\b\s*[=:]?/gi, " high ").replace(/\b(?:t_?min|temp(?:erature)?(?:_2m)?_min(?:_c)?)\b\s*[=:]?/gi, " low ").replace(/\bprecipitation_(?:sum|mm)\b\s*[=:]?/gi, " rain ").replace(/\b[A-Z]{2}[A-Z0-9]\d{8}\b/g, " ").replace(/-?\d{1,3}\.\d+ ?°? ?[NSns]?\s*,\s*-?\d{1,3}\.\d+ ?°? ?[EWew]?/g, " ");
  const { rest } = findDates(plain, () => 2000);
  const { rule, text: ruled } = readRule(rest.toLowerCase().replace(/\s+/g, " ").replace(/\b(\d+) ?(?:h|hr|hrs|hours?|days?|weeks?|am|pm|%|percent)\b|\d+(?:\.\d+)? ?%/g, " "));
  const fahrenheit = /°f\b|\bfahrenheit\b|\d ?f\b/.test(rest.toLowerCase()) && !/°c\b|\bcelsius\b|\d ?c\b/.test(rest.toLowerCase());
  // The day's figures, when the question gives them: "Observed: 31.2 °C and 0 mm".
  let given = "";
  const text = ruled.replace(OBSERVED, (piece) => { if (/forecast|predict|expect/.test(piece)) return piece; given += `${piece} , `; return " , "; });
  const claim = figures(text, fahrenheit);
  if (Object.keys(claim).length === 0) return null;
  const { limit, wet, ...measured } = given ? figures(given, fahrenheit) : {};
  return { ...claim, rule, ...(Object.keys(measured).length > 0 ? { given: measured } : {}) };
}
