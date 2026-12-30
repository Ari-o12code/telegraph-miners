import { badInput } from "../../lib/errors.js";
import { addDays, findDates, longDate } from "../../lib/dates.js";
import { KINDS, SHOPS } from "./shops.js";

const plural = (count, unit) => `${count} ${unit}${count === 1 ? "" : "s"}`;
const say = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
const SOURCE = ["published return policies, as listed by shopping guides in December 2026"];
const KIND_NAMES = { electronics: "electronics", apple: "Apple products", phone: "phones", appliance: "major appliances", "major appliance": "major appliances", opened: "opened items", kindle: "Kindle books", registry: "registry items", "own brand": "its own brands", sephora: "Sephora products", watch: "premium watches", bike: "bikes", computer: "computers and processors", recording: "recording and DJ gear", vintage: "vintage instruments", nook: "NOOK devices", mattress: "mattresses", baby: "baby items", upholstery: "quick-ship upholstery", "pre-owned": "pre-owned items", sale: "sale items", "last act": "Last Act items", "final offer": "final-offer items" };
const own = (name) => (/s$/.test(name) ? `${name}'` : `${name}'s`).replace(/('s)'$/, "$1");
const kindName = (kind) => KIND_NAMES[kind] ?? kind;

const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const WORDS = Object.keys(NUMBERS).join("|");
const inDays = (count, unit) => { const value = NUMBERS[count.toLowerCase()] ?? (/^an?$/i.test(count) ? 1 : Number(count)); return /^d/i.test(unit) ? value : /^w/i.test(unit) ? value * 7 : /^m/i.test(unit) ? value * 30 : value * 365; };

// When it was bought and when it would go back.
function when(text, today) {
  const dates = findDates(text, (month, day) => { const year = Number(today.slice(0, 4)); return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` > addDays(today, 60) ? year - 1 : year; }).dates;
  const ago = text.match(new RegExp(`\\b(\\d{1,4}|an?|${WORDS})\\s+(days?|weeks?|months?|years?)\\s+(?:ago|earlier|old|later|after)\\b`, "i")) ?? text.match(new RegExp(`\\b(?:after|for|had it|it'?s been|has been)\\s+(\\d{1,4}|an?|${WORDS})\\s+(days?|weeks?|months?|years?)\\b`, "i")) ?? text.match(new RegExp(`\\bday (\\d{1,3})()\\b`, "i"));
  const passed = ago ? (ago[2] === "" ? Number(ago[1]) : inDays(ago[1], ago[2])) : null;
  if (dates.length >= 2) { const [first, second] = dates.slice(0, 2).sort(); return { bought: first, back: second, passed: Math.round((Date.parse(second) - Date.parse(first)) / 86_400_000) }; }
  if (dates.length === 1 && passed !== null) return { bought: dates[0], back: addDays(dates[0], passed), passed };
  if (dates.length === 1) return { bought: dates[0], back: today, passed: Math.round((Date.parse(today) - Date.parse(dates[0])) / 86_400_000), open: true };
  return passed === null ? null : { bought: null, back: null, passed };
}

// The window for these goods, and why.
function windowFor(shop, text) {
  const bare = text.replace(shop.said, " ");
  const found = shop.kinds.filter(({ kind }) => KINDS[kind]?.test(shop.name === "Apple" ? text : bare));
  // The narrower kind of goods wins: a phone before electronics.
  const pick = found.sort((a, b) => a.days - b.days).find(({ kind }) => kind !== "opened") ?? found[0] ?? null;
  return pick ? { days: pick.days, kind: pick.kind } : { days: shop.days, kind: null };
}
const spell = (shop, { days, kind }) => (kind === "last act" ? "no returns" : days === 0 ? "no time limit" : days === 2 ? "48 hours" : `${days} days`);

function holidayFor(shop, bought, days) {
  if (!shop.holiday || !bought || bought < shop.holiday.first || bought > shop.holiday.last) return null;
  const usual = days ? addDays(bought, days) : null;
  return usual && usual < shop.holiday.until ? shop.holiday.until : null;
}

const TOPICS = [
  [/\b(?:law|legal\w*|right|rights|entitled|must|have to|required)\b/i, "The law sets a floor and shops can go further. In the EU and UK you can cancel most online orders within 14 days of delivery, and in the UK you can reject faulty goods for a full refund within 30 days. In the US no federal law makes a shop take back goods that aren't faulty, though some states make shops post their policy. Custom, perishable and unsealed hygiene items are usually exempt."],
  [/\brestocking fee/i, "A restocking fee is a cut of the refund, often 10 to 20%, that a shop keeps for opened electronics, special orders and large items. It isn't charged when the item is faulty or wrong, and some US states limit it."],
  [/\bfinal sale\b|\bclearance\b/i, "Final sale means the shop won't refund or exchange the item unless it is faulty or not as described. It must be shown before you buy."],
  [/\bfault\w*|\bdefect\w*|\bbroken\b|\bdamaged\b/i, "A faulty item is covered beyond the normal return window. In the UK you have 30 days to reject it for a full refund and up to six years to claim a repair or replacement, in the EU there is a two-year guarantee, and in the US the maker's warranty and the implied warranty apply. Keep the receipt and photos."],
  [/\b(?:without|no|lost)\b[^?]*\breceipt/i, "Without a receipt, most shops look the purchase up by card, phone number or account. If they can't, they usually ask for photo ID and give store credit at the lowest recent price, and some refuse."],
  [/\bhow (?:long|many days)\b[^?]*\brefund\b|\brefund\b[^?]*\b(?:take|arrive|show)/i, "A refund usually reaches a card 3 to 10 business days after the shop receives the item. Store returns are quicker, and refunds to a gift card or account credit are often the same day."],
  [/\b(?:average|typical|usual|standard|normal|common)\b/i, "30 days is the most common return window. Electronics are often 14 or 15 days, big-box shops such as Target, Walmart and Home Depot give 90, and a few such as IKEA, Zappos and L.L.Bean give a year."],
];

function answerOne(shop, text, today) {
  const window = windowFor(shop, text);
  const { days, kind } = window;
  const time = when(text, today);
  const base = { retailer: shop.name, return_window_days: kind === "last act" ? 0 : days || null, conditions: shop.conditions, verified: true, sources: [`${shop.name} return policy, as listed by shopping guides in December 2026`] };
  const goods = kind ? ` for ${kindName(kind)}` : "";
  const intro = shop.varies ? (shop.name === "Etsy" ? "Etsy has no single return window, because each seller sets one" : shop.name === "Dollar Tree" ? "Dollar Tree doesn't give refunds, only exchanges for unopened items with a receipt" : `${shop.name} gives ${spell(shop, window)}`) : kind === "last act" ? `${shop.name} doesn't take back Last Act items` : days === 0 ? `${shop.name} sets no time limit on returns${goods}` : `${own(shop.name)} return window is ${spell(shop, window)}${goods}`;
  const rest = shop.kinds.filter((one) => one.kind !== kind && one.kind !== "last act" && !(kind && /apple|phone/.test(one.kind) && days === one.days)).slice(0, 4).map((one) => `${kindName(one.kind)} ${one.days === 2 ? "48 hours" : `${one.days} days`}`);
  const usual = kind && !shop.varies ? ` Most other goods get ${shop.days ? `${shop.days} days` : "no time limit"}.` : "";
  const more = `${usual}${!kind && rest.length ? ` Exceptions: ${rest.join(", ")}.` : ""}${shop.member ? ` ${shop.member[0].toUpperCase()}${shop.member.slice(1)}.` : ""}`;
  const terms = ` Conditions: ${shop.conditions.join("; ")}.`;
  const cost = shop.cost ? ` Return cost: ${shop.cost[0].toLowerCase()}${shop.cost.slice(1)}.`.replace(": a fee", ": a fee").replace(/: (\d)/, ": $1") : "";
  const until = shop.holiday && shop.holiday.until >= today ? ` For the 2026 holidays, most items bought ${longDate(shop.holiday.first).replace(/^\w+ /, "")} to ${longDate(shop.holiday.last).replace(/^\w+ /, "")} can go back until ${longDate(shop.holiday.until).replace(/^\w+ /, "")}.` : "";
  const last = text.split(/(?<=[.!?])\s+/).filter((part) => /\?/.test(part)).at(-1) ?? text;
  // "What happens after 30 days?" asks about the time past the window.
  const later = /^\W*what (?:happens|if|can)\b/i.test(last) && time && !time.bought && !shop.varies && days > 0 && time.passed >= days;
  if (later) { const after = shop.conditions.filter((one) => /\b(?:after|store credit|gift card|day \d)/i.test(one)); return { ...base, answer: `${after.length ? `After that you no longer get a full refund: ${say(after)}.` : `${shop.name} doesn't have to take it back after that, though a manager may still offer store credit or an exchange.`} ${intro}.${more} A faulty item is still covered by the maker's warranty or consumer law.` }; }

  // A purchase of a known age.
  if (time && !shop.varies) {
    const extended = holidayFor(shop, time.bought, days);
    const end = time.bought && days ? extended ?? addDays(time.bought, days) : null;
    const asksDate = /\b(?:when|what (?:date|day)|last day|deadline|until when|by when|how long)\b/i.test(last) && !/^\W*(?:can|could|may|is|am|will|would|do|does)\b/i.test(last);
    const inTime = days === 0 && kind !== "last act" ? true : end ? time.back <= end : time.passed <= days;
    const member = !inTime && shop.member ? shop.member.match(/(\d+)/)?.[1] : null;
    const span = `${plural(time.passed, "day")} after buying it`;
    const lead = kind === "last act" ? "No. " : asksDate ? "" : /\b(?:too late|expired|outside|miss\w*|past)\b/i.test(last) ? (inTime ? "No. " : "Yes. ") : inTime ? "Yes, by date. " : "No. ";
    const fact = days === 0 ? `${intro}, so ${time.passed} days is no obstacle.` : `${intro}${end ? `, so something bought on ${longDate(time.bought)} can go back until ${longDate(end)}${extended ? " under the holiday extension" : ""}` : ""}${asksDate && time.open ? "" : `. ${time.back && time.bought && !time.open ? `${longDate(time.back)} is ${span.replace(" after buying it", " after that")}` : time.open ? `Today is day ${time.passed}` : `Day ${time.passed}`}${time.back ? "," : " is"} ${inTime ? "inside" : "past"} the window`.replace(/, inside/, ", inside").replace(", past", ", past")}.`;
    return { ...base, last_return_date: end, answer: `${lead}${fact}${member ? ` Members get longer: ${shop.member}.` : ""}${terms}${!inTime ? " Past the window, a faulty item is still covered by the maker's warranty or consumer law." : cost}` };
  }
  // "Members get a year": checked against what members get.
  const forMembers = /\bmembers?\b|\bmembership\b|\bcard ?holders?\b/i.test(text) && shop.member?.match(/(\d+)/)?.[1];
  const told = text.match(/\b(an?|\d{1,3})[- ](?:extra |more |additional )?(day|week|month|year)s?\b/i);
  if (forMembers && told) { const said = inDays(told[1], told[2]); const true_ = said === Number(forMembers); return { ...base, answer: `${true_ ? "Yes" : "No"}. ${shop.name}'s members get this: ${shop.member}. Everyone else gets ${spell(shop, window)}${goods}.${terms}${cost}` }; }
  // A claimed window.
  const claim = text.match(new RegExp(`\\b(\\d{1,3}|${WORDS})[- ](days?|weeks?|months?|years?)\\b`, "i"));
  const receipt = /\breceipts?\b|\bproof of purchase\b/i.test(last);
  const fee = /\b(?:fee|free|cost|charge|pay|shipping|postage|restocking)\b/i.test(last);
  if (claim && /\?|\b(?:verify|confirm|check)\b/i.test(text) && /\b(?:is|does|do|can|are|true|correct|right|confirm|verify|still|has|offer)\b/i.test(text) && !shop.varies) {
    const said = inDays(claim[1], claim[2]);
    const other = shop.kinds.find((one) => one.days === said);
    const same = said === days || (days === 0 && /no (?:time )?limit/i.test(text));
    const allows = /^\W*can\b/i.test(last) && (days === 0 || said <= days);
    return { ...base, answer: `${same || allows ? "Yes" : "No"}. ${intro}${same ? "" : `, not ${plural(said, "day")}`}.${!same && other ? ` The ${said} days applies to ${kindName(other.kind)}.` : ""}${!same && shop.member?.includes(String(said)) ? ` ${shop.member[0].toUpperCase()}${shop.member.slice(1)}.` : more}${terms}${until}`.replace(allows && !same ? /, not \d+ days?/ : "§", "") };
  }
  // "At any time" is a claim too.
  if (/\b(?:any ?time|no (?:time )?limit|unlimited|forever|for life|lifetime|whenever)\b/i.test(text) && !shop.varies) return { ...base, answer: `${days === 0 && kind !== "last act" ? "Yes" : "No"}. ${intro}.${more}${terms}` };
  const timing = TOPICS.find(([pattern]) => /refund/.test(pattern.source) && /arrive/.test(pattern.source));
  if (timing[0].test(last)) return { ...base, answer: `${timing[1]} ${intro}.${more}` };
  if (receipt) { const rule = shop.conditions.find((one) => /receipt|proof of purchase|looked up|lookup|\bID\b/i.test(one)); const lead = /^\W*(?:do|does|is|can)\b/i.test(last) ? (/^no receipt/i.test(rule ?? "no receipt") ? (/\bwithout\b/i.test(last) ? "Yes, usually. " : "No, not always. ") : /\bwithout\b/i.test(last) ? (/without|otherwise|or store credit/i.test(shop.conditions.join(" ")) ? "Yes, but on worse terms. " : "Not usually. ") : "Yes, for a full refund. ") : ""; return { ...base, answer: `${lead}${rule ? `${shop.name} asks for this: ${say(shop.conditions.filter((one) => /receipt|proof of purchase|looked up|lookup|\bID\b/i.test(one)))}.` : `${shop.name} looks the purchase up by order, card or account, so a paper receipt isn't always needed.`} ${intro}.${more}` }; }
  if (fee && shop.cost && /\b(?:window|how long|how many days|policy)\b/i.test(last)) return { ...base, answer: `${intro}. On cost: ${shop.cost[0].toLowerCase()}${shop.cost.slice(1)}.${more}${terms}${until}` };
  if (fee && shop.cost) return { ...base, answer: `${/^\W*(?:are|is|do|does)\b[^?]*\bfree\b/i.test(last) ? (/^free/i.test(shop.cost) ? "Yes. " : "Not always. ") : /^\W*(?:do|does|is|will)\b/i.test(last) ? (/^(?:free[^,]*$|no restocking)/i.test(shop.cost) ? "No. " : "Yes, in some cases. ") : ""}${shop.cost}. ${intro}.${more}${terms}` };
  if (/\bopened|\bused\b|\bworn\b|\bwore\b|\bwashed\b|\btried (?:it|them) on\b/i.test(text) && !/^\W*(?:how|what|when|which|who)\b/i.test(last) && !kind) { const rule = shop.conditions.filter((one) => /open|unused|unworn|worn|used|original|condition|new/i.test(one)); const fine = rule.find((one) => /accepted/i.test(one)); const barred = rule.find((one) => /unworn|unused|unopened|original condition|with tags|can't come back|final|exchange only/i.test(one)); return { ...base, answer: `${/^\W*(?:can|does|do|will|is|may)\b/i.test(last) ? (fine ? "Yes. " : barred ? "Not usually. " : "Often, if it is in good condition. ") : ""}${intro}, and the condition matters. ${rule.length ? `Its terms: ${rule.join("; ")}.` : "It takes back items in good condition."}${more}${cost}` }; }
  // "Can I return X?": yes within the window, unless a condition rules X out.
  const barred = shop.conditions.find((one) => /can't come back|excluded|non-returnable/i.test(one) && (one.match(/[a-z]{4,}/gi) ?? []).some((word) => !/^(?:items?|goods|come|back|excluded|marked|some|unless|without|sale)$/i.test(word) && new RegExp(`\\b${word.replace(/s$/i, "")}`, "i").test(last)));
  const lead = /^\W*(?:can|could|may|will|does|do)\b[^?]*\b(?:return|tak(?:e|es)|bring|send|accept|refund|exchange)/i.test(last) && !shop.varies ? (barred ? "No, not usually. " : kind === "last act" ? "No. " : days === 0 ? "Yes. " : `Yes, within ${spell(shop, window)}. `) : "";
  return { ...base, answer: `${lead}${intro}${shop.name === "Etsy" ? ". Many choose 14 to 30 days" : ""}.${more}${terms}${cost}${until} Shops change these terms, so check the receipt or the shop's page before going.` };
}

function compare(shops, text) {
  const rows = shops.slice(0, 5).map((shop) => ({ shop, window: windowFor(shop, text) }));
  const worth = ({ window }) => (window.days === 0 ? 1e6 : window.days);
  const sorted = [...rows].sort((a, b) => worth(b) - worth(a));
  const short = /\b(?:shortest|strictest|worst|least)\b/i.test(text);
  const best = short ? sorted.at(-1) : sorted[0];
  const tie = worth(sorted[0]) === worth(sorted.at(-1));
  const list = sorted.map(({ shop, window }) => `${shop.name} gives ${shop.varies && shop.name === "Etsy" ? "whatever each seller sets" : spell(shop, window)}${window.kind ? ` for ${kindName(window.kind)}` : ""}${shop.member ? ` (${shop.member})` : ""}`);
  return { retailer: say(rows.map(({ shop }) => shop.name)), return_window_days: best.window.days || null, conditions: rows.flatMap(({ shop }) => shop.conditions.slice(0, 1).map((one) => `${shop.name}: ${one}`)), verified: true, sources: SOURCE, answer: `${tie ? "They give the same time" : `${best.shop.name} has the ${short ? "shorter" : "longer"} return window`}. ${say(list)}. ${rows.map(({ shop }) => `${shop.name}: ${shop.cost[0].toLowerCase()}${shop.cost.slice(1)}`).join(". ")}.` };
}

// A policy written out in the request, applied to the purchase it describes.
function givenPolicy(text, today) {
  const rule = text.match(new RegExp(`\\b(?:within|policy (?:is|of|allows|gives)|allows?|accepts? returns?(?: for| within| up to)?|gives?|has a|have|returns? (?:for|within|up to)|window (?:is|of))\\s+(?:returns? )?(?:within |for |up to |a )?(\\d{1,3}|${WORDS})[- ](days?|weeks?|months?)`, "i")) ?? text.match(new RegExp(`\\b(\\d{1,3}|${WORDS})[- ](days?|weeks?|months?)[- ](?:return|refund|money[- ]back)`, "i"));
  if (!rule) return null;
  const limit = inDays(rule[1], rule[2]);
  const rest = `${text.slice(0, rule.index)} ${text.slice(rule.index + rule[0].length)}`;
  const time = when(rest, today);
  if (!time) return null;
  const inTime = time.passed <= limit;
  const end = time.bought ? addDays(time.bought, limit) : null;
  const sealed = /\b(?:must be|only if|needs? to be|have to be)\s+(?:unopened|sealed|unused|unworn)\b/i.test(text) && /\b(?:i|we|she|he|they|customer|buyer|was|been|already)\b[^.?!]*\b(?:opened|wore|worn|used)\b/i.test(rest);
  const yes = inTime && !sealed;
  return { retailer: null, return_window_days: limit, last_return_date: end, conditions: [], verified: false, sources: ["the policy in the request"], answer: `${yes ? "Yes" : "No"}. The policy gives ${plural(limit, "day")}${end ? `, which runs out on ${longDate(end)}` : ""}, and ${time.back && !time.open ? `${longDate(time.back)} is day ${time.passed}` : `this is day ${time.passed}`}, so it is ${inTime ? "inside" : `${plural(time.passed - limit, "day")} past`} the window.${sealed ? " It has been opened or used, though, and the policy excludes that." : ""}${!inTime ? " If the item is faulty, warranty and consumer law still apply." : ""}` };
}

export function returnPolicy({ retailer = "", question = "" }, now = Date.now()) {
  const text = [question, retailer && !question.toLowerCase().includes(retailer.toLowerCase()) ? retailer : ""].filter(Boolean).join("\n").replace(/\b(?:christmas|black friday)(?= (?:returns?|refund|holiday|extension|extended|deadline|policy|gifts?|presents?|period|window)\b)/gi, "holiday");
  if (!/\p{L}/u.test(text)) throw badInput("Name the retailer, such as Target or IKEA.");
  const today = new Date(now).toISOString().slice(0, 10);
  const find = (source) => { const rows = SHOPS.filter(({ said }) => said.test(source)); return rows.filter(({ name, said }) => !rows.some((other) => other.name !== name && other.name.startsWith(`${name} `) && !said.test(source.replace(new RegExp(other.said.source, "gi"), " ")))); };
  let shops = find(text);
  if (retailer && !/\b(?:from|at)\s+[A-Z]/.test(question)) { const named = find(retailer); if (named.length) shops = [...named, ...shops.filter((one) => !named.includes(one) && /\b(?:or|vs\.?|versus|than|compar\w*|between|both|longer|better)\b/i.test(text))]; }
  const seller = text.match(/\b(?:from|at|to|by)\s+(?:the )?([A-Z][\w'&.]*(?:\s+[A-Z&][\w'&.]*){0,3})/g)?.map((part) => find(part)).find((rows) => rows.length === 1)?.[0];
  if (shops.length > 1 && seller && /\b(?:bought|purchased|got|ordered)\b/i.test(text) && !/\b(?:or|vs\.?|versus|than|compar\w*)\b/i.test(text)) shops = [seller];
  // A product's maker isn't the shop: an Apple watch bought at Best Buy.
  if (shops.length > 1 && shops.some(({ name }) => name === "Apple") && !/^\W*apple\W*$/i.test(retailer) && !/\bapple store\b|\bapple or\b|\bor apple\b|\bapple vs|\bvs\.? apple\b/i.test(text)) shops = shops.filter(({ name }) => name !== "Apple");
  if (shops.length > 1 && /\b(?:samsung|dell|lego|nike|adidas|levi)/i.test(text) && !/\b(?:or|vs\.?|versus|than|compar\w*)\b/i.test(text)) { const sellers = shops.filter(({ name }) => !/^(?:Samsung|Dell|Lego|Nike|Adidas|Levi's)$/.test(name)); if (sellers.length) shops = sellers; }
  if (shops.length > 1 && shops.some(({ name }) => name === "Kohl's" || name === "JCPenney")) shops = shops.filter(({ name }) => name !== "Sephora" || /\bor sephora\b/i.test(text));
  if (!shops.length) {
    const given = givenPolicy(text, today);
    if (given) return { ...given, retailer: retailer || null };
    const topic = TOPICS.find(([pattern]) => pattern.test(question || text));
    if (topic && (!retailer || /\b(?:any|general|unknown|stores?|shops?|retailers?|not (?:given|specified))\b/i.test(retailer) || retailer.split(/\s+/).length > 6)) return { retailer: null, return_window_days: null, conditions: [], verified: false, sources: ["consumer law in the US, UK and EU"], answer: topic[1] };
    if (/\b(?:longest|best|most generous|unlimited|no time limit)\b/i.test(text)) return { retailer: "Costco, Nordstrom, Trader Joe's, IKEA, Zappos and L.L.Bean", return_window_days: 365, conditions: ["proof of purchase or account lookup"], verified: true, sources: SOURCE, answer: "Costco, Nordstrom, Patagonia and Trader Joe's set no time limit on most goods. IKEA, Zappos, Chewy and L.L.Bean give 365 days, and Target, Walmart, Home Depot, Lowe's and Kohl's give 90. Electronics are shorter almost everywhere, such as 90 days at Costco and 15 at Best Buy." };
    const name = (retailer || question).trim().slice(0, 80);
    return { retailer: retailer || null, return_window_days: null, conditions: [], verified: false, sources: [], answer: `I couldn't confirm a return policy for ${name}, so I won't guess a number of days. Look for "Returns" at the foot of its site or on the receipt. For online orders in the EU and UK the law gives at least 14 days from delivery, and most US shops give 30.` };
  }
  if (shops.length > 1) return compare(shops, text);
  const [shop] = shops;
  const stated = /\b(?:policy says|policy states|told me|according to (?:the|their) policy)\b/i.test(text) ? givenPolicy(text, today) : null;
  return stated ? { ...stated, retailer: shop.name } : answerOne(shop, text, today);
}
