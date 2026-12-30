import { addUp, findMoney, sayMoney } from "../../lib/money.js";

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

// Dates with a day, as [written, day, month, year].
function datesIn(text) {
  const found = [];
  for (const [said, day, month, year] of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH}\\.?,? (\\d{4})\\b`, "gi"))) found.push([said, Number(day), MONTHS.indexOf(month.toLowerCase()) + 1, Number(year)]);
  for (const [said, month, day, year] of text.matchAll(new RegExp(`\\b${MONTH}\\.? (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})\\b`, "gi"))) found.push([said, Number(day), MONTHS.indexOf(month.toLowerCase()) + 1, Number(year)]);
  for (const [said, year, month, day] of text.matchAll(/\b(\d{4})-(\d\d)-(\d\d)\b/g)) found.push([said, Number(day), Number(month), Number(year)]);
  return found;
}
const real = ([, day, month, year]) => month >= 1 && month <= 12 && day >= 1 && day <= DAYS[month - 1] && !(month === 2 && day === 29 && (year % 4 !== 0 || (year % 100 === 0 && year % 400 !== 0)));

// Things that can't be on a document older than they are.
const FIRST = [
  [/\beuros?\b|€|\bEuropean Central Bank\b/i, 1998, "the euro and its central bank came in 1998 and 1999"],
  [/\bQR codes?\b/i, 1994, "QR codes were invented in 1994"],
  [/\bhttps?:|\bwebsites?\b|\bwww\.|\bverification link\b/i, 1991, "there were no public websites before 1991"],
  [/\bweb address\b|\bmobile app\b|\be-?mail address\b/i, 1991, "web addresses came after 1991"],
  [/\bGDPR\b|\bGeneral Data Protection Regulation\b/i, 2016, "the GDPR was adopted in 2016"],
  [/\bblockchain\b|\bbitcoin\b/i, 2008, "blockchains date from 2008"],
  [/\b(?:United Nations|UNICEF|UNESCO)\b/i, 1945, "the United Nations was founded in 1945"],
  [/\bEuropean Union\b/i, 1992, "the European Union was founded by a treaty of 1992"],
  [/\bNATO\b/i, 1949, "NATO was founded in 1949"],
  [/\b(?:zip|postal) code\b/i, 1941, "postal codes came later than the date"],
  [/\bDNA (?:test|result|profile)\b/i, 1985, "DNA tests date from the 1980s"],
  [/\bphotocop\w+|\blaser[- ]print\w*/i, 1949, "office copiers and laser printers came after that date"],
  [/\bNaira\b|₦/i, 1973, "the naira was introduced in 1973"],
  [/\bWhats ?App\b/i, 2009, "WhatsApp was launched in 2009"],
  [/\b(?:Facebook|Instagram|Twitter|TikTok)\b/i, 2004, "that social network is newer than the date"],
  [/\b(?:smartphone|iPhone)\b/i, 2007, "smartphones came after that date"],
  [/\bGPS\b|\bWGS ?84\b/i, 1984, "GPS coordinates in WGS 84 date from 1984 or later"],
  [/\bbarcodes?\b/i, 1974, "barcodes came into use in 1974"],
  [/\bUSB\b|\bWi-?Fi\b/i, 1996, "that technology is newer than the date"],
];

const SIGNS = [
  [/\b(?:photoshop|(?:edited|altered|modified|changed) (?:in|with|after|by hand|\w+ days?)|tampered|pasted (?:over|in)|white-?out|correction fluid|overwritten|erased)\b/i, "it was edited after it was made", 3],
  [/\b(?:doesn't|does not|don't|do not|didn't|did not) (?:add up|match|agree|reconcile)\b|\bmismatch\w*|\binconsisten\w*/i, "its details don't agree with each other", 3],
  [/\b(?:another|different|second|wrong|two|several|mixed|multiple) (?:different )?(?:font|typeface|ink|paper|colou?r)s?\b/i, "part of it is in a different type or material", 2],
  [/\b(?:misspel\w*|(?:spelled|spelt) (?:wrong\w*|incorrectly)|wrong(?:ly)? spel\w+|typos?|spelling (?:mistakes?|errors?)|untied states|goverment|recieve|ministy)\b/i, "it has spelling faults an issuer wouldn't make", 2],
  [/\b(?:no|missing|without (?:an? )?|lacks? (?:an? )?)\s*(?:signature|seal|stamp|watermark|serial number|hologram)\b|\b(?:signature|seal|stamp|watermark|serial number|hologram) (?:is|are) (?:missing|blurr\w*|absent)\b/i, "a mark it should carry is missing", 2],
  [/\bpixelat\w*|\bblurr(?:y|ed)\b|\blow[- ]resolution\b|\bpoor(?:ly)? (?:print\w*|cop\w+)\b/i, "its logo or print is of poor quality, as in a copy", 2],
  [/\b(?:no record|not (?:on|in) (?:the |its |their )?(?:register|registry|record|list|database)|never issued|issuer (?:denies|denied|says it (?:didn't|did not|never))|couldn't be found|does not exist|doesn't exist)\b/i, "the issuer or its register doesn't have it", 3],
  [/\b(?:wrong|invalid|incorrect|impossible) (?:number of digits|check digit|format|length|serial|iban|number)\b|\btoo (?:many|few) digits\b/i, "a number in it isn't valid", 3],
  [/\bidentical signatures?\b|\bsame signature image\b|\bsignature\b[^.]{0,40}\bto the pixel\b/i, "the signature is a copied image", 3],
  [/\b(?:SPF|DKIM|DMARC)\b[^.]{0,20}\bfail\w*|\bfail\w*[^.]{0,20}\b(?:SPF|DKIM|DMARC)\b/i, "its sender failed the mail checks that show who sent it", 3],
  [/\bgift cards?\b/i, "it asks for gift cards, which no real authority takes as payment", 3],
  [/\b(?:reverse image search|stock (?:photo|template))\b|\b(?:downloaded|online|word) template\b/i, "it was made from a public template or image", 2],
  [/\b(?:pay|send|transfer)\b[^.]{0,60}\b(?:fee|charge|tax|deposit)\b[^.]{0,80}\b(?:release\w*|unlock\w*|claim|receive)\b/i, "it asks for a fee before money is released, as advance-fee fraud does", 3],
];
const OFFICIAL = /\b(?:(?:central|world) bank|united nations|ministry|government|embassy|police|court|tax (?:office|authority)|revenue service|immigration|federal|department of|university|unit|commission|lottery|compensation)\b/i;
const FREE_MAIL = /@(?:gmail|yahoo|hotmail|outlook|aol|proton(?:mail)?)\.\w+/i;
const MARKS = /\b(?:sign(?:ed|ature)|witness\w*|stamp\w*|seal\w*|registrar|notari\w*|serial|reference|ref\.?|invoice|receipt|certificate no|account)\b/i;

// The largest amount is the total when the text calls it one: do the amounts before it add up?
function sumFault(text) {
  const [, before, last] = text.match(/([\s\S]*)\btotal\b(?! (?:hours|pages))([^\n]*)/i) ?? [];
  if (!last || /\bless\b|discount|deduct/i.test(text)) return null;
  const total = findMoney(last)[0];
  // "3 notebooks at $4.00" counts as one line of $12.00.
  const priced = [...before.matchAll(/=\s*([$€£₦]\s?[\d,]+(?:\.\d+)?)/g)].map(([, one]) => one);
  const parts = priced.length > 1 ? findMoney(priced.join(", ")) : findMoney(before.replace(/\b(\d+)\s+(?:[\p{L}-]+\s+){0,3}(?:x|@|at)\s*([$€£₦])\s?([\d,]+(?:\.\d+)?)(?: each)?/giu, (_, count, sign, price) => `${sign}${(Number(count) * Number(price.replaceAll(",", ""))).toFixed(2)}`));
  const sub = findMoney(before.match(/\bsub-?total\b([\s\S]*)/i)?.[1] ?? "");
  const list = sub.length ? sub : parts;
  if (!total || list.length < 2 || list.some(([, currency]) => currency !== total[1])) return null;
  const sum = addUp(list.map(([amount]) => amount));
  return Math.abs(sum - total[0]) < 0.015 ? { fits: `the amounts add up to ${sayMoney(...total)}` } : { fault: `the amounts add up to ${sayMoney(sum, total[1])}, not ${sayMoney(...total)}` };
}

// Opening balance, money in and money out against the closing balance.
function balanceFault(text) {
  const read = (pattern) => { const said = text.match(pattern)?.[1]; return said ? findMoney(said)[0] ?? null : null; };
  const [open, into, out, close] = [/\bopening balance\b([^,;.\n]*(?:,\d{3})*[^,;\n]*)/i, /\b(?:deposits?|credits?|money in|paid in)\b([^,;\n]*(?:,\d{3})*[^,;\n]*)/i, /\b(?:withdrawals?|debits?|money out|paid out)\b([^,;\n]*(?:,\d{3})*[^,;\n]*)/i, /\bclosing balance\b([^;\n]*)/i].map(read);
  if (!open || !close || (!into && !out)) return null;
  const due = open[0] + (into?.[0] ?? 0) - (out?.[0] ?? 0);
  return Math.abs(due - close[0]) < 0.015 ? null : `the closing balance should be ${sayMoney(due, close[1])}, not ${sayMoney(...close)}`;
}

const DAY = "(sunday|monday|tuesday|wednesday|thursday|friday|saturday)";
// Two dates the wrong way round, by the words in front of them.
const ORDER = [
  [/\b(?:issued?|starts?|from|valid from|effective|commenc\w+|began|begins)\b[^.]{0,15}$/i, /\b(?:expir\w+|ends?|until|valid (?:to|until|through)|terminat\w+)\b[^.]{0,15}$/i, "it expires or ends before it starts"],
  [/\b(?:born|birth)\b[^.]{0,20}$/i, /\b(?:registered|issued?|printed|graduat\w+|married|died|employed|signed)\b[^.]{0,20}$/i, "it was issued before the person was born"],
  [/\b(?:created|creation date|edited|modified)\b[^.]{0,20}$/i, /\bdated\b[^.]{0,15}$/i, "the file was made after the date it carries"],
];

// The checks that need no reading: dates, sums, things too new for the date and plain signs of fraud.
export function byRules(text) {
  const signs = [];
  const dates = datesIn(text);
  for (const date of dates) if (!real(date)) signs.push([`${date[0]} is not a real date`, 3]);
  const years = [...dates.map(([, , , year]) => year), ...[...text.matchAll(/(?:\b(?:in|from|dated|issued|made)\b[^.\d]{0,20}|\b(?:an?|the) )(1[89]\d\d|20\d\d)\b(?!\s*(?:%|people|items|units))/gi)].map(([, year]) => Number(year))].filter((year) => year >= 1800);
  for (const [pattern, since, why] of years.length ? FIRST : []) if (pattern.test(text) && Math.max(...years) < since) signs.push([`${why}, after its date of ${Math.max(...years)}`, 3]);
  for (const [pattern, why, weight] of SIGNS) if (pattern.test(text)) signs.push([why, weight]);
  const time = ([, day, month, year] = []) => (year ? Date.UTC(year, month - 1, day) : NaN);
  for (const date of dates.filter(real)) {
    const said = text.match(new RegExp(`\\b${DAY},?\\s+(?:the\\s+)?${date[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i"))?.[1];
    const day = new Date(time(date)).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
    if (said && said.toLowerCase() !== day.toLowerCase()) signs.push([`${date[0]} was a ${day}, not a ${said}`, 3]);
  }
  const after = (pattern) => dates.find(([said]) => pattern.test(text.slice(0, text.indexOf(said)).split(/[;\n]|, (?=[a-z]+ed\b)/i).at(-1)));
  for (const [early, late, why] of ORDER) {
    const [one, two] = [after(early), after(late)];
    if (one && two && one !== two && (/file/.test(why) ? time(one) > time(two) + 86_400_000 : time(two) < time(one))) signs.push([`${why}: ${one[0]} against ${two[0]}`, 3]);
  }
  // A commission, licence or stamp that had run out before the date it was used on.
  const [, lapsed] = text.match(/\b(?:commission|licen[cs]e|authority|registration|appointment|accreditation)\b[^.;]{0,30}\b(?:expired|ended|lapsed|revoked)\b(?: on| in)?\s*([^.;]{4,25})/i) ?? [];
  const over = lapsed && dates.find(([said]) => lapsed.includes(said));
  const used = over && dates.find((date) => date !== over && time(date) > time(over));
  if (used) signs.push([`the authority behind it ended on ${over[0]}, before its date of ${used[0]}`, 3]);
  const balance = balanceFault(text);
  if (balance) signs.push([balance, 3]);
  const died = dates.find(([said]) => /\b(?:death|died|deceased)\b[^.]*$/i.test(text.slice(0, text.indexOf(said))));
  const signed = dates.find(([said]) => /\b(?:signed|executed|made)\b[^.]{0,20}$/i.test(text.slice(0, text.indexOf(said))));
  if (time(died) < time(signed)) signs.push([`it was signed on ${signed[0]}, after the death on ${died[0]}`, 3]);
  const [, gone, given] = text.match(/\bexpired? (?:in|on)?\s*(\d{4})\b[\s\S]{0,60}\bissued?(?: date)?(?: of| in)?\s*(\d{4})\b/i) ?? [];
  if (given && given > gone) signs.push([`it was issued in ${given}, after it expired in ${gone}`, 3]);
  const cited = text.match(/\b(?:cites?|refers? to|mentions?|quotes?|under)\b[^.]{0,60}\b(?:passed|adopted|enacted|signed|issued|published|of)\b[^.\d]{0,10}(\d{4})\b/i)?.[1];
  if (cited && dates.length && Number(cited) > Math.max(...dates.map(([, , , one]) => one))) signs.push([`it cites something from ${cited}, later than its own date`, 3]);
  if (OFFICIAL.test(text) && FREE_MAIL.test(text)) signs.push(["an official body doesn't write from a free mail address", 3]);
  const sum = sumFault(text);
  if (sum?.fault) signs.push([sum.fault, 3]);
  const next = "Confirm it with the issuer, using contact details from the issuer's own site.";
  const by = "rules";
  // Net pay is gross pay less what is taken off.
  const pay = (pattern) => findMoney(text.match(pattern)?.[1] ?? "")[0]?.[0];
  const [gross, net] = [pay(/\bgross(?: pay| salary)?\b([^,;.]*(?:,\d{3})*[^,;]*)/i), pay(/\bnet(?: pay| salary)?\b([^;]*)/i)];
  if (gross && net) {
    const off = [...text.matchAll(/\b(?:tax|pension|insurance|deductions?|national insurance|ni|loan|union dues)\b([^,;]*(?:,\d{3})*)/gi)].map(([, one]) => findMoney(one)[0]?.[0] ?? 0);
    const due = gross - addUp(off);
    if (off.some(Boolean) && Math.abs(due - net) > 0.5) signs.push([`net pay should be ${sayMoney(due, findMoney(text)[0][1])}, not ${sayMoney(net, findMoney(text)[0][1])}`, 3]);
  }
  const [, courses, each, credits] = text.match(/\b(\d+) (?:courses|modules|subjects|items)\b[^.]*?\b(\d+) credits? each\b[^.]*?\btotal(?: credits)?\D{0,5}(\d+)/i) ?? [];
  if (courses && courses * each !== Number(credits)) signs.push([`${courses} at ${each} credits come to ${courses * each}, not ${credits}`, 3]);
  if (/\b(?:pay|asks?(?:ing)? for|send|request\w*)\b[^.]{0,30}\b(?:release|processing|clearance|activation|unlock\w*) fee\b/i.test(text)) signs.push(["it asks for a fee before money is released, as advance-fee fraud does", 3]);
  if (signs.length) {
    const weight = signs.reduce((total, [, one]) => total + one, 0);
    const verdict = weight >= 6 ? "forged" : "suspicious";
    return { verdict, confidence: Math.min(0.95, 0.55 + weight * 0.05), evidence: signs.map(([why]) => why), why: `The deciding point: ${signs[0][0]}.`, next, by };
  }
  if (/\?/.test(text) && !dates.length && !findMoney(text).length) return null;
  const backed = /(?<!\b(?:not|never|un|be|to be)\s)\b(?:confirmed|verified|matches|matching|match|found|listed) (?:by|with|in|on|the|an?|its|registry)\b/i.test(text) && "it was confirmed with the issuer or a register";
  const facts = [backed, dates.length && `its ${dates.length === 1 ? `date, ${dates[0][0]}, is` : "dates are"} real`, sum?.fits, MARKS.test(text) && "it names a signature, a number or a mark that can be checked"].filter(Boolean);
  if (facts.length < 2 && !(backed && /\b(?:number|register|registry|issuer)\b/i.test(text))) return { verdict: "inconclusive", confidence: 0.4, evidence: facts.length ? facts : ["no date, sum or mark to check"], why: "There is too little in it to test.", next, by };
  return { verdict: "authentic", confidence: 0.6, evidence: facts, why: "It agrees with itself and shows no sign of forgery.", next, by };
}
