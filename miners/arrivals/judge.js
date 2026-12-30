import { addDays, longDate } from "../../lib/dates.js";
import { DATE, after, before, dayIn, open, span } from "./calendar.js";
import { FREIGHT, coastOf, seaDays } from "./services.js";

const NOW_HERE = /\b(?:deliver(?:ed|y)|arriv(?:ed|es)|receiv(?:ed)|came|got (?:it|here|there)|turned up|reached|landed|signed for)\b[^.?!]{0,32}$/i;
const STILL = /\b(?:it(?:'s| is)(?: now)?|today is|as of|still|hasn'?t|has not|not (?:yet )?(?:here|arrived|delivered)|no sign|waiting|nothing)\b[^.?!]{0,40}$/i;
const PROMISE = /\b(?:promis\w*|due|expected|estimated|guarante\w*|scheduled|window|between|deadline|by|quoted|supposed|should (?:have )?(?:arrive|been))\b[^.?!]{0,32}$/i;
const GONE = /\b(?:ship(?:ped|s)?|sent|left|dispatched|posted|mailed|picked up|collected|handed over|dropped off|ordered|placed|departed|sailed|tendered|label)\b[^.?!]{0,32}$/i;

function told(text, today) {
  return [...text.matchAll(new RegExp(`\\b${DATE}`, "gi"))].map((match) => {
    const lead = text.slice(Math.max(0, match.index - 60), match.index);
    // The nearest word before the date says what the date is.
    const at = (pattern) => { const found = lead.match(pattern); return found ? found.index : -1; };
    const kinds = [["still", at(STILL)], ["gone", at(GONE)], ["here", at(NOW_HERE)], ["promise", at(PROMISE)]].filter(([, index]) => index >= 0).sort((a, b) => b[1] - a[1]);
    const iso = dayIn(match[0], today, false);
    // "Says it arrives on Friday" is still a promise.
    const kind = kinds[0]?.[0] === "here" && iso > today && /\barriv(?:e|es|ing)\b[^.?!]{0,32}$/i.test(lead) ? "promise" : kinds[0]?.[0] ?? null;
    return { iso, kind, said: match[0] };
  }).filter((one) => one.iso);
}
const between = (from, to, working) => { let count = 0; for (let date = from; date < to;) { date = addDays(date, 1); if (!working || open(date)) count += 1; } return count; };
const plural = (count, unit) => `${count} ${unit}${count === 1 ? "" : "s"}`;

// A window given by two dates: "between 12 and 16 January".
function windowDates(text, today) {
  const both = text.match(new RegExp(`\\b(?:between|from|window(?: is| of|:)?|(?:promised|due|expected|scheduled|estimated|quoted|delivery)(?: for| between| on|:)?)\\s+(${DATE}|\\d{1,2}(?:st|nd|rd|th)?)\\s+(?:and|to|-|–)\\s+(${DATE}|\\d{1,2}(?:st|nd|rd|th)?)`, "i"));
  if (!both) return null;
  const month = /[a-z]{3,}/i;
  let [first, last] = [both[1], both[2]];
  if (!month.test(first.replace(/st|nd|rd|th/i, "")) && !/-/.test(first)) first = last.replace(/\d{1,2}(?:st|nd|rd|th)?/, first);
  else if (!month.test(last.replace(/st|nd|rd|th/i, "")) && !/-/.test(last)) last = first.replace(/\d{1,2}(?:st|nd|rd|th)?/, last);
  const ends = [dayIn(first, today, false), dayIn(last, today, false)];
  return ends.every(Boolean) && ends[0] <= ends[1] ? ends : null;
}

// Whether a parcel that has arrived, or hasn't, kept its promised time.
export function kept(text, today, stated, published, who) {
  const dates = told(text, today);
  const here = dates.findLast((one) => one.kind === "here") ?? null;
  const still = dates.find((one) => one.kind === "still") ?? null;
  const gone = dates.find((one) => one.kind === "gone") ?? null;
  const range = windowDates(text, today);
  const lateBy = text.match(/\b(\d{1,2}|one|two|three|four|five) (business |working |calendar )?days? (?:late|overdue)\b/i);
  let came = here && !(range && range.includes(here.iso)) ? here : still;
  if (range) {
    came = dates.filter((one) => !range.includes(one.iso) && one.kind !== "gone").at(-1) ?? null;
    if (!came || !/\?/.test(text)) return null;
    const verdict = came.iso < range[0] ? "early" : came.iso > range[1] ? "late" : "inside";
    const off = verdict === "early" ? between(came.iso, range[0], false) : verdict === "late" ? between(range[1], came.iso, false) : 0;
    const yes = /\b(?:late|miss\w*|outside|breach\w*|early)\b/i.test(text.split(/[.!]\s/).at(-1)) ? verdict !== "inside" : verdict === "inside";
    return { transit_days_min: null, transit_days_max: null, earliest_date: range[0], latest_date: range[1], is_estimate: false, answer: `${yes ? "Yes" : "No"}. The window runs from ${longDate(range[0])} to ${longDate(range[1])}, and ${longDate(came.iso)} is ${verdict === "inside" ? "inside it" : `${plural(off, "day")} ${verdict === "late" ? "after it closes" : "before it opens"}`}.` };
  }
  if (lateBy && gone && published) {
    const latest = after(gone.iso, published.range[1], published.working);
    return { transit_days_min: published.range[0], transit_days_max: published.range[1], latest_date: latest, is_estimate: true, answer: `It was due by ${longDate(latest)}. ${who} takes ${span(published.range, published.working ? "business day" : "day")}, counted from ${longDate(gone.iso)}.` };
  }
  const vow = dates.find((one) => one.kind === "promise" && one !== came) ?? null;
  if (came && !gone && vow) {
    const [late, soon] = [came.iso > vow.iso, came.iso < vow.iso];
    const [all, open_] = late ? [between(vow.iso, came.iso, false), between(vow.iso, came.iso, true)] : [between(came.iso, vow.iso, false), between(came.iso, vow.iso, true)];
    const asked = text.split(/[.!]\s/).at(-1);
    const lead = /\?/.test(text) && !/\b(?:how|what|when|by how)\b/i.test(asked) ? (/\b(?:late|overdue|miss\w*|breach\w*|delayed)\b/i.test(asked) === late ? "Yes. " : "No. ") : "";
    return { transit_days_min: null, transit_days_max: null, latest_date: vow.iso, is_estimate: false, answer: `${lead}${late || soon ? `It was ${plural(all, "day")} ${late ? "late" : "early"}${open_ !== all ? `, or ${plural(open_, "business day")}` : ""}` : "It came on the promised day"}: promised for ${longDate(vow.iso)} and ${came === still ? "still out on" : "delivered on"} ${longDate(came.iso)}.` };
  }
  if (!came || !gone || came === gone || came.iso < gone.iso) return null;
  const due = dates.find((one) => one.kind === "promise" && one !== came && one !== gone) ?? null;
  const promise = stated ?? (due ? null : published);
  if (!promise && !due) return null;
  const working = promise?.working ?? false;
  const latest = due ? due.iso : after(gone.iso, promise.range[1], working);
  const earliest = due ? due.iso : after(gone.iso, promise.range[0], working);
  const took = between(gone.iso, came.iso, promise ? working : false);
  const unit = working ? "business day" : "day";
  const late = came.iso > latest;
  const over = late ? between(latest, came.iso, false) : 0;
  const overWorking = late ? between(latest, came.iso, true) : 0;
  const measure = late ? `${plural(over, "calendar day")}${overWorking && overWorking !== over ? `, or ${plural(overWorking, "business day")}` : ""}` : "";
  const asksLate = /\b(?:late|overdue|miss\w*|breach\w*|delayed)\b/i.test(text.split(/[.!]\s/).at(-1)) && !/\bon[- ]time\b/i.test(text);
  const open_ = /\b(?:how late|how many|by how|how long|when was|what)\b/i.test(text);
  const lead = !/\?/.test(text) || open_ ? "" : asksLate ? (late ? "Yes. " : "No. ") : late ? "No. " : "Yes. ";
  const basis = due ? `It was due on ${longDate(latest)}` : `${stated ? plural_(promise.range, unit) : `${who} takes ${span(promise.range, unit)}, which`} from ${longDate(gone.iso)} ${stated ? "ends" : "runs out"} on ${longDate(latest)}`;
  const result = came === still ? (late ? `As of ${longDate(came.iso)} it is ${measure} late.` : `On ${longDate(came.iso)} it wasn't late yet.`) : `It arrived on ${longDate(came.iso)}, ${late ? `${measure} late` : came.iso === latest ? "the last day of the window" : "inside the window"}, after ${plural(took, unit)}.`;
  return { transit_days_min: promise?.range[0] ?? null, transit_days_max: promise?.range[1] ?? null, earliest_date: earliest, latest_date: latest, is_estimate: false, answer: `${lead}${result} ${basis}.${working ? " Weekends and holidays aren't counted, nor the day it was handed over." : ""}` };
}
const plural_ = ([low, high], unit) => (low === high ? `${plural(high, unit)}` : `The full ${span([low, high], unit)}`);

// "10 business days from 4 January is what date, or how many calendar days?"
export function converted(text, today) {
  const from = text.match(new RegExp(`\\b(\\d{1,3}) (business |working |calendar )?days? (after|from|following|before)\\s+(${DATE})`, "i"));
  if (from && /\b(?:what|which|when)\b[^?]*\b(?:date|day|is|falls?|end\w*)\b/i.test(text) && !/\bfrom\s+\p{Lu}[\p{L}]+ to\b/u.test(text)) {
    const base = dayIn(from[4], today, true); const count = Number(from[1]); const working = !/^calendar/i.test(from[2] ?? "calendar"); const earlier = /before/i.test(from[3]);
    if (base) { const end = earlier ? before(base, count, working) : after(base, count, working); return { transit_days_min: count, transit_days_max: count, latest_date: end, is_estimate: false, answer: `${longDate(end)}. That is ${count} ${working ? "business " : ""}day${count === 1 ? "" : "s"} ${earlier ? "before" : "after"} ${longDate(base)}, counting from the next day${working ? " and leaving out weekends, Christmas Day and New Year's Day" : ""}. Local public holidays would move it.` }; }
  }
  const ask = text.match(/\b(\d{1,3}) (business|working) days?\b/i);
  if (!ask || !/\bcalendar\b|\bweeks?\b/i.test(text) || !/\bhow (?:many|long)\b|\bconvert|\bequal|\bwhat\b/i.test(text)) return null;
  const count = Number(ask[1]);
  const [first] = told(text, today);
  if (first) { const end = after(first.iso, count, true); const calendar = between(first.iso, end, false); return { transit_days_min: count, transit_days_max: count, latest_date: end, is_estimate: false, answer: `${calendar} calendar days. ${count} business days counted from ${longDate(first.iso)} end on ${longDate(end)}, with weekends and holidays left out and the first day not counted.` }; }
  const weeks = Math.floor(count / 5);
  const rest = count % 5;
  return { transit_days_min: count, transit_days_max: count, is_estimate: true, answer: `About ${count + weeks * 2}${rest ? ` to ${count + weeks * 2 + 2}` : ""} calendar days. ${count} business days is ${weeks ? `${plural(weeks, "week")}${rest ? ` and ${plural(rest, "day")}` : ""}` : plural(rest, "day")} of Monday to Friday, plus the weekends in between and any public holiday.` };
}

const CLOSED = [
  [/\bups\b/i, "No. UPS doesn't collect or deliver on Christmas Day, New Year's Day, Thanksgiving and the other main US holidays. Only its Express Critical service runs then."],
  [/\bfed\s?ex\b/i, "No. FedEx is closed on Christmas Day, New Year's Day, Thanksgiving and the other main US holidays. Only FedEx Custom Critical runs then."],
  [/\busps\b|\bpostal service\b/i, "Mostly not. USPS doesn't deliver ordinary mail or parcels on federal holidays. Priority Mail Express is the exception, and can arrive on any day of the year."],
  [/\bamazon\b/i, "Sometimes. Amazon works through most public holidays, with little or no delivery on Christmas Day."],
  [/\broyal mail\b/i, "No. Royal Mail doesn't collect or deliver on bank holidays, Christmas Day included."],
  [/\bdhl\b/i, "No. DHL Express doesn't collect or deliver on public holidays in the country concerned, unless a special service is booked."],
];
export const WEEKEND = [
  [/\bhome delivery\b/i, "FedEx Home Delivery runs every day of the week, Sundays included, to most US homes."],
  [/\bfed\s?ex ground\b/i, "FedEx Ground delivers to businesses Monday to Friday. Homes are served by Home Delivery, which also runs at weekends."],
  [/\bpriority (?:mail )?express\b/i, "USPS Priority Mail Express can arrive any day of the year, with Sundays and holidays at extra cost in many places."],
  [/\busps\b|\bpostal service\b/i, "USPS delivers letters and parcels Monday to Saturday. On Sundays it brings only Priority Mail Express and some Amazon parcels."],
  [/\bups\b/i, "UPS delivers Ground parcels to homes on Saturdays in most of the US, and Ground Saver on some Sundays. Air services arrive on a Saturday only when Saturday Delivery is chosen."],
  [/\bfed\s?ex\b/i, "FedEx brings Home Delivery at weekends, Sundays included. Express services arrive on a Saturday only when Saturday Delivery is chosen, and not on Sundays."],
  [/\bamazon\b/i, "Amazon delivers seven days a week in most cities."],
  [/\broyal mail\b/i, "Royal Mail delivers parcels Monday to Saturday, and some on Sundays. Special Delivery reaches you on a Saturday only with the Saturday Guaranteed option."],
  [/\bdhl\b/i, "DHL Express delivers Monday to Friday, with Saturday delivery at extra cost in some countries. DHL Paket in Germany delivers Monday to Saturday."],
];
const YES_DAY = { "home delivery": /./, usps: /saturday/i, amazon: /./, "royal mail": /saturday/i };
export function plainFacts(text) {
  const last = text.toLowerCase();
  const asked = /\b(?:do|does|is|are|will|can)\b[^?]*\b(?:saturdays?|sundays?|weekends?)\b[^?]*\?/i.test(text) && /\bdeliver\w*|\barriv\w*|\bcome\b/i.test(text);
  if (asked && !/\b(?:business|working) days?\b/i.test(text)) {
    const row = WEEKEND.find(([pattern]) => pattern.test(text));
    const nextDay = /\bnext[- ]day|\bovernight\b/i.test(text);
    if (nextDay && /\bfriday\b|\bfri\b/i.test(text)) return { transit_days_min: 1, transit_days_max: 1, is_estimate: true, answer: `Not by default. A next-day parcel sent on a Friday normally arrives on Monday, because standard next-day services count working days. It comes on Saturday only when Saturday delivery is offered for the address and chosen, usually at extra cost.${row ? ` ${row[1]}` : ""}` };
    if (row) { const key = Object.keys(YES_DAY).find((name) => last.includes(name)); const yes = key && YES_DAY[key].test(text) && !(key !== "home delivery" && key !== "amazon" && /sunday/i.test(text)); return { is_estimate: false, answer: `${yes ? "Yes. " : /sunday/i.test(text) && key ? "Mostly not. " : ""}${row[1]}` }; }
    return { is_estimate: true, answer: "It depends on the carrier and service. Most express and freight services count Monday to Friday, postal services often deliver on Saturday, and Amazon and FedEx Home Delivery also run on Sunday in many places. Choose Saturday delivery at booking when the date matters." };
  }
  // Public holidays, Christmas above all.
  if (/\b(?:christmas(?: day)?|thanksgiving|new year'?s day|public holidays?|bank holidays?|federal holidays?|holidays)\b/i.test(text) && /\b(?:do|does|is|are|will|can)\b[^?]*\b(?:deliver\w*|work\w*|run\w*|open|operat\w*|mov\w*|ship\w*|pick\w*|count\w*)\b[^?]*\?/i.test(text) && !new RegExp(`\\b\\d{4}-\\d\\d|\\bfrom\\b`).test(text)) {
    const row = CLOSED.find(([pattern]) => pattern.test(text));
    return { is_estimate: false, answer: row ? row[1] : "Mostly not. Carriers don't count public holidays as business days, and most don't collect or deliver on them. Premium express and same-day services are the exception, at extra cost." };
  }
  const zone = text.match(/\bzone\s*([1-9])\b/i);
  if (zone && !/\bfrom\b[^?]*\bto\b\s+[A-Z]/.test(text)) {
    const at = Math.max(2, Number(zone[1]));
    const [miles, low, high] = { 2: ["up to 150", 1, 2], 3: ["151 to 300", 1, 2], 4: ["301 to 600", 2, 3], 5: ["601 to 1,000", 2, 3], 6: ["1,001 to 1,400", 3, 4], 7: ["1,401 to 1,800", 3, 5], 8: ["over 1,800", 4, 5], 9: ["US territories such as Guam", 5, 10] }[at];
    return { transit_days_min: low, transit_days_max: high, is_estimate: true, answer: `Zone ${at} ground usually takes ${low} to ${high} business days. Zones measure distance from the origin, and zone ${at} is ${miles}${at < 9 ? " miles" : ""}. Air services take the same 1, 2 or 3 days whatever the zone.` };
  }
  return null;
}

// Air against rail, sea and road on one route.
export function byMode(text, ends, miles, land) {
  const [from, to] = ends ?? [];
  if (!to || !/\b(?:or|vs|versus|against|compare\w*|faster|fastest|quicker|quickest|between|than|which|each|both|differen\w*)\b/i.test(text)) return null;
  const NAMES = { Air: /\bair\b|\bplane\b|\bflown\b/i, Rail: /\brail\b|\btrain\b/i, Sea: /\bsea\b|\bocean\b|\bship\b(?! from)|\bvessel\b|\bcontainer\b/i, Road: /\broad\b|\btruck\w*\b|\blorry\b/i };
  const asked = Object.keys(NAMES).filter((name) => NAMES[name].test(text));
  if (asked.length < 2) return null;
  const same = Boolean(from && from.country === to.country);
  const days = {
    Air: FREIGHT.find(({ name }) => name === "Air freight").days(miles, { same }),
    Rail: FREIGHT.find(({ name }) => name === "Rail freight").days(miles, { land }),
    Sea: from && coastOf(from) && coastOf(to) ? seaDays(coastOf(from), coastOf(to)) : null,
    Road: land ? [14, 22] : miles === null ? null : [Math.max(1, Math.ceil((miles * 1.2) / 550) - 1), Math.max(1, Math.ceil((miles * 1.2) / 550)) + (same ? 0 : 2)],
  };
  const rows = asked.filter((name) => days[name]).map((name) => ({ name, range: days[name] })).sort((a, b) => a.range[1] - b.range[1]);
  if (rows.length < 2) return null;
  return { transit_days_min: rows[0].range[0], transit_days_max: rows[0].range[1], is_estimate: true, answer: `${rows[0].name} is fastest${from ? `, ${from.name} to ${to.name}` : ` to ${to.name}`}: ${rows.map(({ name, range }) => `${name.toLowerCase()} takes ${span(range, "day")}`).join(", ")}, terminal to terminal. Air costs the most${asked.includes("Sea") ? " and sea the least" : ""}. Add a few days for collection, customs and final delivery. These are usual times, not a guarantee.` };
}
