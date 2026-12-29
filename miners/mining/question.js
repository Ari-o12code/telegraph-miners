import { findDates, latestYear } from "../../lib/dates.js";

const GROUPED = /(?<=\d)[,_](?=\d{3}(?!\d))/g;
const FIGURE = "(\\d+(?:\\.\\d+)?)\\s*(k|thousand|m|million)?";
const SCALE = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6 };
const SIZE = { t: 1e-3, p: 1, e: 1e3 };
const RATE = "(tera|peta|exa|[tpe])\\s?h(?:ash(?:es)?)?(?:\\s?\\/\\s?s(?:ec(?:ond)?)?|\\s?per second|s)?(?![a-z])";
const value = (digits, scale) => Number(digits) * (SCALE[scale?.toLowerCase()] ?? 1);
const sizeOf = (letter) => SIZE[letter[0].toLowerCase()];

// Heights named in a sentence, in the order written.
export function readHeights(input) {
  const text = input.replace(GROUPED, "");
  const named = [...text.matchAll(/\b(?:blocks?|heights?)(?:\s+(?:height|number|no\.?))?s?\s*(?:of|is|at|=|:)?\s*#?(\d{1,8})(?![\d.]*\d|\s*(?:sats?|btc|usd|dollars|%|days?|hours?))(?:\s*(?:,|and|or|to|vs\.?|versus|with|against|than)+\s*(?:block|height)?\s*#?(\d{4,8})(?![\d.]*\d|\s*(?:sats?|btc|usd|dollars|%)))?/gi)].flatMap(([, one, two]) => (two ? [one, two] : [one]));
  const hashed = named.length ? [] : [...text.matchAll(/#(\d{1,8})\b/g)].map(([, one]) => one);
  return [...new Set([...named, ...hashed].map(Number))];
}

// The figure a question states for the hashprice, in sats per PH/s per day, or in dollars.
function readStated(text) {
  const per = `(?:\\s*(?:\\/|per|a|for)\\s*(?:(?:one|1|each)\\s*)?${RATE})?`;
  const found = text.match(new RegExp(`\\$\\s?${FIGURE}${per}`, "i")) ?? null;
  if (found && !/^\s*(?:\/|per|a)?\s*kwh/i.test(text.slice(found.index + found[0].length))) return { money: "usd", amount: value(found[1], found[2]) / (found[3] ? sizeOf(found[3]) : 1), at: found.index };
  const named = text.match(new RegExp(`${FIGURE}\\s*(sats?|satoshis?|btc|bitcoins?|usd|(?:us )?dollars?)(?![a-z])${per}`, "i"));
  if (!named) return null;
  const unit = named[3].toLowerCase();
  const money = /^sat/.test(unit) ? "sats" : /^b/.test(unit) ? "sats" : "usd";
  return { money, amount: (value(named[1], named[2]) * (/^b/.test(unit) ? 1e8 : 1)) / (named[4] ? sizeOf(named[4]) : 1), at: named.index };
}

function readUnit(text) {
  const size = text.match(new RegExp(`(?:\\/|per|a|for|one|1)\\s*${RATE}`, "i"));
  const every = [...text.matchAll(new RegExp(`(?<![a-z\\d.])(?<!\\d\\s)(?<!j\\/)(?:1\\s?)?${RATE}`, "gi"))].map(([, name]) => name[0].toUpperCase());
  return {
    money: /\b(?:usd|dollars?)\b|\$/i.test(text) ? "usd" : /\b(?:in )?(?:btc|bitcoins)\b/i.test(text) && !/\bsat/i.test(text) ? "btc" : "sats",
    size: size ? size[1][0].toUpperCase() : "P",
    also: [...new Set(every)],
  };
}

const AMOUNT = "(\\d+(?:\\.\\d+)?(?:e\\+?\\d+)?)\\s*(k|thousand|m|million|bn|billion|t|trillion)?";
const PAID = `${AMOUNT}\\s*(sats?|satoshis?|btc|bitcoins?)(?![a-z])`;
const PART = "(?:total |full |whole |block |transaction |miner )*(?:rewards?|subsidy|payout|fees?)";
const large = (digits, scale) => Number(digits) * ({ ...SCALE, bn: 1e9, billion: 1e9, t: 1e12, trillion: 1e12 }[scale?.toLowerCase()] ?? 1);
const inSats = ([, digits, scale, unit]) => Math.round(large(digits, scale) * (/^b/i.test(unit) ? 1e8 : 1));

// The block's own figures when a question hands them over, and the text with them taken out.
export function readSupplied(text) {
  let rest = text;
  const take = (pattern) => {
    const found = rest.match(new RegExp(pattern, "i"));
    if (found) rest = `${rest.slice(0, found.index)} ${rest.slice(found.index + found[0].length)}`;
    return found;
  };
  const difficulty = take(`difficulty\\s*(?:of|was|is|at|=|:|about|~)*\\s*${AMOUNT}(?![a-z])`);
  const amounts = { reward: null, subsidy: null, fees: null };
  for (let part; (part = take(`(${PART})(?:,? (?:fees included|with fees|including (?:transaction )?fees|in total),?)?\\s*(?:(?:of|was|were|is|at|=|:|about|~|paid|totall?ing)\\s*)*${PAID}(?!\\s*(?:\\/|per|a)\\s)(?:\\s*,?\\s*(?:including|with) (?:the )?(?:transaction )?fees)?`) ?? take(`()${PAID}\\s*(?:of|in|as|for)?\\s*(?:the\\s)?(${PART})`));) {
    const name = part[1] || part[5];
    const kind = /subsidy/i.test(name) ? "subsidy" : /fees?$/i.test(name) ? "fees" : "reward";
    amounts[kind] ??= inSats(part.slice(1));
  }
  const reward = amounts.reward ?? (amounts.subsidy !== null && amounts.fees !== null ? amounts.subsidy + amounts.fees : null);
  return { rest, difficulty: difficulty ? large(difficulty[1], difficulty[2]) : null, reward };
}

const LIMIT = /\b(more than|greater than|higher than|over|above|exceeds?|at least|less than|lower than|under|below|at most)\b[^.?]{0,25}$/i;

// Percentages mean a pool's cut, time running, room for error, or the share of a reward that came from fees.
const SHARES = {
  room: /within|tolerance|error|margin|\+\/-|±|give or take/gi,
  uptime: /uptime|online|running|availab/gi,
  poolFee: /pool|commission|operator|net of|\bcut\b/gi,
  feeShare: /\bfees|share|portion|rewards?\b/gi,
};

// Each percentage takes the meaning of the nearest word that gives it one.
function readShares(text) {
  const shares = { poolFee: null, uptime: null, room: null, feeShare: null, feeLimit: null };
  for (const found of text.matchAll(/(\d+(?:\.\d+)?)\s?(?:%|percent)/gi)) {
    const end = found.index + found[0].length;
    const words = Object.entries(SHARES).flatMap(([kind, pattern]) => [...text.matchAll(pattern)].map((word) => ({ kind, far: word.index < found.index ? found.index - word.index - word[0].length : word.index - end })));
    const [near] = words.filter(({ far }) => far <= 30).sort((one, two) => one.far - two.far);
    if (!near || Number(found[1]) >= 100) continue;
    shares[near.kind] ??= Number(found[1]);
    if (near.kind === "feeShare") shares.feeLimit ??= text.slice(0, found.index).match(LIMIT)?.[1] ?? null;
  }
  return shares;
}

const NOW = /\b(?:latest|current(?:ly)?|newest|right now|today|now|chain tip|most recent|at the moment)\b/i;

export function readQuestion(input, today = new Date().toISOString().slice(0, 10)) {
  const text = input.replace(GROUPED, "").replace(/\s+/g, " ");
  const { dates } = findDates(text, latestYear(today));
  const heights = readHeights(text);
  const { rest, ...supplied } = readSupplied(text);
  const spot = rest.replace(/block(?:s| height)?\s*#?\d+/gi, " ");
  const stated = readStated(spot);
  const limit = stated && spot.slice(0, stated.at).match(LIMIT)?.[1].toLowerCase();
  const fleet = spot.match(new RegExp(`(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s?${RATE}`, "i"));
  const power = fleet ? Number(fleet[1]) * sizeOf(fleet[2]) : null;
  const efficiency = spot.match(/(\d+(?:\.\d+)?)\s?(?:j\/th|joules? per tera\w*|w\/th)/i);
  const tariff = spot.match(/(?:\$\s?(\d*\.?\d+)|(\d+(?:\.\d+)?)\s?(?:cents?|c|¢)|(\d*\.\d+)\s?(?:usd|dollars?))\s*(?:\/|per|a)\s?(?:kwh|kilowatt)/i);
  return {
    heights, dates, supplied, ...readShares(rest), limit: limit ?? null,
    stated: stated && stated.amount > 0 && !(tariff && stated.at === tariff.index) ? stated : null,
    now: NOW.test(text),
    subsidyOnly: /\b(?:exclud\w+|without|ignor\w+|before|no|not counting) (?:any |the |all )?(?:transaction )?fees\b|\bsubsidy[- ]only\b|\bonly the (?:block )?subsidy\b/i.test(text),
    power: power && !(power === 1 || /^(?:0\.001|1000)$/.test(String(power))) ? { size: power, text: fleet[0].replace(/\s+/g, " ") } : null,
    efficiency: efficiency ? Number(efficiency[1]) : null,
    tariff: tariff ? (tariff[1] ?? tariff[3] ? Number(tariff[1] ?? tariff[3]) : Number(tariff[2]) / 100) : null,
    unit: readUnit(spot.replace(/(?:j|w|joules?)\s?(?:\/|per)\s?(?:th\b|tera\w*)|\S+\s?(?:cents?|dollars?|usd)?\s?(?:\/|per|a)\s?(?:kwh|kilowatt\S*)/gi, " ")),
  };
}
