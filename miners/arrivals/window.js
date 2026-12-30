import { badInput } from "../../lib/errors.js";
import { longDate } from "../../lib/dates.js";
import { countryName } from "../../lib/countries.js";
import { CARRIERS, EUROPE, FREIGHT, LINES, abroad, coastOf, seaDays } from "./services.js";
import { after, before, days, span } from "./calendar.js";
import { byMode, converted, kept, plainFacts } from "./judge.js";
import { milesBetween, readRoute } from "./route.js";

// Several stages added up: "2 days handling, 5 days transit and 1 day for customs".
function stages(text) {
  const STAGE = /\b(?:pick(?:ing)?(?: and |[ &-]+)pack(?:ing)?|line[- ]?haul|production|manufactur\w*|handling|processing|packing|pick-?up|transit|shipping|customs|clearance|inspection|trucking|drayage|last mile|delivery|ocean|sea|air|rail|dwell|port|warehouse|linehaul|sorting)\b/i;
  // People write either "transit 5 days" or "5 days transit", so go by which comes first.
  const nameFirst = text.search(STAGE) !== -1 && text.search(STAGE) < text.search(/\b\d{1,3}(?:\s*(?:-|–|to)\s*\d{1,3})?[- ]*(?:business |working |calendar )?days?\b/i);
  const found = nameFirst ? [...text.matchAll(/\b(pick(?:ing)?(?: and |[ &-]+)pack(?:ing)?|line[- ]?haul|sorting|warehouse|clearance|production|handling|processing|packing|pickup|transit|shipping|customs(?: clearance)?|inspection|trucking|drayage|last mile|delivery|ocean|sea|air|rail|dwell|port)[a-z ]{0,16}?(?:takes?|time|is|of|:|=)*\s*(\d{1,3})(?:\s*(?:-|–|to)\s*(\d{1,3}))?[- ]*(business |working |calendar )?days?\b/gi)] : [...text.matchAll(/\b(\d{1,3})(?:\s*(?:-|–|to)\s*(\d{1,3}))?[- ]*(business |working |calendar )?days?\b(?:\s+(?:of|for|in|on|at|to))?\s*(?:the |a |an )?((?!and\b|then\b|plus\b)[a-z][a-z -]{2,28}?)?(?=\s+(?:and|plus|then|is|are|before|after)\b|[^a-z -]|$)/gi)];
  const rows = [];
  for (const match of found) {
    const early = /^\d/.test(match[1]);
    const [low, high, name, unit] = early ? [match[1], match[2], match[4], match[3]] : [match[2], match[3], match[1], match[4]];
    const stage = name?.match(STAGE)?.[0].toLowerCase();
    if (stage && !rows.some((row) => row.stage === stage)) rows.push({ stage, low: Number(low), high: Number(high ?? low), working: /business|working/i.test(unit ?? "") });
  }
  return rows.length >= 2 ? rows : null;
}
const COUNT = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const TOPICS = [
  [/\bout for delivery\b/i, "Out for delivery means the parcel is on the van, so it normally comes the same day, by about 8 or 9 PM local time. If it doesn't, it goes back to the depot and is usually tried again the next working day. Ask the carrier once a full day has passed."],
  [/\b(?:label created|pre-?shipment|awaiting (?:item|collection|pick-?up)|shipping label)\b/i, "That status means the sender has made a label but the carrier hasn't scanned the parcel yet, so the delivery time hasn't started. If it stays that way for 2 or 3 working days, ask the sender whether it was handed over."],
  [/\b(?:tracking|status)\b[^?]*\b(?:not? (?:been )?(?:updat|mov|chang)\w*|stuck|hasn'?t (?:updat|mov|chang)\w*|no updates?)|\bstuck\b[^?]*\b(?:transit|tracking)\b/i, "Tracking often stays the same for 1 to 3 days while a parcel travels between depots, and for up to a week on a sea or postal route abroad. Contact the carrier when nothing has changed for 5 working days at home or 10 abroad."],
  [/\b(?:business|working) days?\b[^?]*\b(?:calendar|weekend|mean|count|include|differen\w*|holiday)|\b(?:calendar|weekends?|saturday|sunday)\b[^?]*\b(?:business|working) days?\b|\b(?:do|does|are) weekends? count/i, "Business days are Monday to Friday, without public holidays. The count starts the working day after the carrier takes the parcel, so a 3-day service handed over on a Thursday is due the next Tuesday. Calendar days count every day, which is how sea and postal times from Asia are often quoted."],
  [/\bcut-?off\b/i, "A cut-off is the latest time a parcel can be handed over and still count as shipped that day. After it, the clock starts the next working day, which adds a day, or three over a weekend."],
  [/\bcustoms\b/i, "Customs usually clears a parcel within a day, and 1 to 3 days is common for freight. Missing papers, a vague description, unpaid duty or an inspection can add a week or more. Carriers' published times often leave customs out."],
  [/\b(?:why|cause\w*|reasons?|factors?|affect\w*|delay\w*|late|vary|varies|slow\w*)\b/i, "Delivery times move with distance, the service level, the cut-off time, weekends and holidays, customs, weather, peak season before Christmas and Lunar New Year, and remote addresses. Allow 1 or 2 extra days within a country and 3 to 5 across a border when the date matters."],
  [/\b(?:guarantee\w*|refund|money[- ]back)\b/i, "Only some services guarantee the day, mostly express ones such as next-day air. Ground, economy and most postal services give an estimate, so a late parcel isn't refunded. Check the service guide, since weather and customs are usually excluded."],
  [/\b(?:calculat\w*|estimat\w*|work(?:ed)? out|determin\w*|predict\w*|how is|how are|formula)\b/i, "A delivery window is the handover day, plus handling, plus the service's transit days, counted in working days, plus a margin for customs, holidays and remote areas. Give it as a range from the fastest usual time to the slowest, and work back from the slowest when a date must be met."],
  [/\bfaster\b|\bfastest\b|\bspeed up\b|\bexpress\b[^?]*\bstandard\b/i, "Express air is fastest: next day inside most countries and 1 to 3 working days across borders. Ground takes 1 to 5 working days, postal economy 1 to 3 weeks abroad, rail between China and Europe 12 to 20 days, and sea freight 2 to 7 weeks."],
];

// Which carrier and service the text names, and that service's published days.
const NORTH = ["US", "CA", "MX"];
function pick(carrier, text, home, miles, from, to) {
  const byRoad = !from || !to || (NORTH.includes(from) && NORTH.includes(to)) || !NORTH.includes(carrier.from);
  const rows = carrier.services.filter(([name, , inside, across]) => (home ? inside : across && (byRoad || name !== "Ground")));
  const bare = text.replace(carrier.said, " ");
  const named = rows.find(([, pattern]) => pattern.test(bare)) ?? null;
  const row = named ?? rows.find(([name]) => name === carrier.usual[home ? 0 : 1]) ?? rows[0];
  if (!row) return null;
  const given = row[home ? 2 : 3];
  const range = typeof given === "function" ? given(miles) : typeof given === "string" ? abroad(given, from, to) : given;
  return { service: row[0], range, named: Boolean(named), others: rows.filter((one) => one !== row).slice(0, 3).map((one) => { const other = one[home ? 2 : 3]; const time = typeof other === "function" ? other(miles) : typeof other === "string" ? abroad(other, from, to) : other; return [one[0], time]; }) };
}
const nameOf = (carrier, service) => (carrier.name.includes(service) ? carrier.name : `${carrier.name} ${service}`.replace(/\b(\S+) \1\b/, "$1"));
const UNION = "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE".split(" ");
const away = (end) => /^(?:AK|HI)$/.test(end?.state ?? "");

function summed(parts, { text, start, due, carrier }) {
  const working = parts.every((row) => row.working) || (/\b(?:business|working) days?\b/i.test(text) && !/\bcalendar\b/i.test(text));
  const low = parts.reduce((sum, row) => sum + row.low, 0);
  const high = parts.reduce((sum, row) => sum + row.high, 0);
  const unit = working ? "business day" : "day";
  const list = parts.map(({ stage, low: a, high: b }) => `${stage} ${a === b ? a : `${a} to ${b}`}`).join(", ");
  const arrive = start ? [after(start, low, working), after(start, high, working)] : null;
  const lead = arrive && due && /\?/.test(text) ? `${arrive[1] <= due ? "Yes" : arrive[0] > due ? "No" : "Maybe"}. ` : "";
  return { carrier: carrier?.name ?? null, service: null, transit_days_min: low, transit_days_max: high, unit: `${unit}s`, earliest_date: arrive?.[0] ?? null, latest_date: arrive?.[1] ?? null, is_estimate: true, answer: `${lead}It adds up to ${span([low, high], unit)}: ${list}.${arrive ? ` Starting ${longDate(start)}, it should arrive ${arrive[0] === arrive[1] ? `on ${longDate(arrive[0])}` : `between ${longDate(arrive[0])} and ${longDate(arrive[1])}`}${due ? `, against ${longDate(due)}` : ""}.` : ""}${working ? " Weekends and holidays are left out." : " That counts every day of the week."} Stages that overlap would shorten it, and any wait between them would lengthen it.` };
}

function sideBySide(rivals, text, ends) {
  const [from, to] = ends ?? [null, null];
  const home = to ? (from?.country ?? rivals[0].from) === to.country : true;
  const miles = from && to ? milesBetween(from, to) : null;
  const rows = rivals.map((carrier) => { const words = text.match(new RegExp(`(?:${carrier.said.source})(?:\\s+[\\w'-]+){0,4}`, "i"))?.[0] ?? text; const found = pick(carrier, words, home, miles, from?.country ?? carrier.from, to?.country); return found && { name: carrier.name.includes(found.service) ? carrier.name : `${carrier.name} ${found.service}`.replace(/\b(\S+) \1\b/, "$1"), range: found.range, unit: carrier.calendar ? "day" : "business day" }; }).filter(Boolean).sort((a, b) => a.range[1] - b.range[1] || a.range[0] - b.range[0]);
  if (rows.length < 2) throw badInput("Name two carriers that serve the route.");
  const [best, next] = rows;
  const same = best.range[0] === next.range[0] && best.range[1] === next.range[1];
  return { carrier: best.name, service: best.name, transit_days_min: best.range[0], transit_days_max: best.range[1], unit: `${best.unit}s`, is_estimate: true, answer: `${same ? `${best.name} and ${next.name} take about the same time` : `${best.name} is usually faster`}${from && to ? `, ${from.name} to ${to.name}` : ""}: ${rows.map((row) => `${row.name} takes ${span(row.range, row.unit)}`).join(", and ")}. Price, cut-off times and weekend delivery may decide it instead. This is an estimate from published service times, not a guarantee.` };
}

export function deliveryWindow({ carrier: given = "", route = "", question = "" }, now = Date.now()) {
  const text = [question, route && !question.includes(route) ? route : "", given && !question.includes(given) ? given : ""].filter(Boolean).join("\n").replace(new RegExp(`\\b(${COUNT.join("|")})(?=[- ](?:(?:business|working|calendar)[- ])?days?\\b)`, "gi"), (word) => String(COUNT.indexOf(word.toLowerCase()) + 1));
  // "FedEx 2Day" and "3 Day Select" are names and not promises.
  const plain = text.replace(/\b(fed\s?ex|ups|usps)(?:\s+express)?\s+[23](?:nd|rd)?[- ]?day\b(?!s| (?:window|promise|estimate|quote))/gi, "$1");
  if (!/\p{L}/u.test(text)) throw badInput("Name the carrier and the route, such as FedEx Ground from Chicago to Miami.");
  const today = new Date(now).toISOString().slice(0, 10);
  const carrier = CARRIERS.find(({ said }) => said.test(given)) ?? CARRIERS.find(({ said }) => said.test(text)) ?? null;
  const freight = (carrier && !/\b(?:ltl|ftl|truckload|ocean|sea freight|air freight|freight)\b/i.test(text)) ? null : FREIGHT.find(({ said }) => said.test(given)) ?? FREIGHT.find(({ said }) => said.test(text)) ?? null;
  const ends = readRoute(route, question || text);
  const stated = plain.match(/\b(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})[- ]*(business|working|calendar)?[- ]*days?\b(?! (?:late|overdue|ago))/i) ?? plain.match(/\b(\d{1,2})(?=[- ]*(business|working|calendar)?[- ]*days?\b(?! (?:late|overdue|ago)))/i);
  const { start, due } = days(text, today);
  const topic = TOPICS.find(([pattern]) => pattern.test(text));
  const line = LINES.find(([, pattern]) => pattern.test(text))?.[0] ?? null;

  const fact = plainFacts(text) ?? converted(text, today);
  if (fact) return { carrier: carrier?.name ?? null, ...fact };
  const land = Boolean(ends?.[0] && ends[1] && ends[0].country !== ends[1].country && ends.some((end) => /^(?:CN|KZ)$/.test(end.country)) && ends.some((end) => EUROPE.includes(end.country)));
  const modes = byMode(text, ends, ends?.[0] && ends[1] ? milesBetween(...ends) : null, land);
  if (modes) return { carrier: null, route: ends[0] ? `${ends[0].name} to ${ends[1].name}` : null, ...modes };
  if (/\bsame[- ]day\b/i.test(text) && !carrier && ends?.[0] && ends[1] && ends[0].lat !== null && ends[1].lat !== null) {
    const apart = milesBetween(...ends);
    const near = apart <= 100;
    return { carrier: null, service: "Same-day courier", route: `${ends[0].name} to ${ends[1].name}`, transit_days_min: near ? 0 : 1, transit_days_max: near ? 0 : 2, unit: "days", is_estimate: true, answer: `${near ? "Yes" : "Not with a normal parcel service"}. ${ends[0].name} to ${ends[1].name} is about ${Math.max(1, Math.round(apart))} miles, ${near ? "which a local same-day courier covers when it is booked by about midday. A standard parcel takes 1 to 3 business days." : "so same-day needs a dedicated driver or a parcel sent on the next flight, at a high price. Overnight express is the usual fastest choice."}` };
  }
  // A parcel that has arrived, or is still out, is judged against the promise, or the published time.
  const quoted = plain.match(/\b(\d{1,3})(?:\s*(?:-|–|to)\s*(\d{1,3}))?[- ]*(business|working|calendar)?[- ]*days?\b(?!\s+(?:late|overdue|ago|after|early))/i);
  const promise = quoted ? { range: [Number(quoted[1]), Number(quoted[2] ?? quoted[1])], working: /business|working/i.test(quoted[3] ?? "") || (!quoted[3] && /\b(?:business|working) days?\b/i.test(text)) } : null;
  const usual = carrier && !freight ? pick(carrier, text, ends?.[1] ? (ends[0]?.country ?? carrier.from ?? ends[1].country) === ends[1].country : true, ends?.[0] && ends[1] ? milesBetween(...ends) : null, ends?.[0]?.country ?? carrier.from, ends?.[1]?.country) : null;
  const judged = kept(text, today, promise, usual && { range: usual.range, working: !carrier.calendar }, usual && nameOf(carrier, usual.service));
  if (judged) return { carrier: carrier?.name ?? null, route: ends?.[0] && ends[1] ? `${ends[0].name} to ${ends[1].name}` : null, ...judged };

  // Two services of one carrier side by side.
  if (carrier && !freight && usual && /\b(?:or|vs|versus|compare\w*|faster|quicker|than|between|differen\w*)\b/i.test(text)) {
    const home = ends?.[1] ? (ends[0]?.country ?? carrier.from ?? ends[1].country) === ends[1].country : !/\binternational|\babroad|\boverseas/i.test(text);
    const miles = ends?.[0] && ends[1] ? milesBetween(...ends) : null;
    const both = carrier.services.filter(([, pattern]) => pattern.test(text.replace(carrier.said, " "))).map(([name]) => ({ name, found: pick({ ...carrier, services: carrier.services.filter((one) => one[0] === name), usual: [name, name] }, text, home, miles, ends?.[0]?.country ?? carrier.from, ends?.[1]?.country) })).filter(({ found }) => found?.range).sort((a, b) => a.found.range[1] - b.found.range[1] || a.found.range[0] - b.found.range[0]);
    if (both.length === 2) {
      const [quick, slow] = both; const unit = carrier.calendar ? "day" : "business day";
      const level = quick.found.range.join() === slow.found.range.join();
      return { carrier: carrier.name, service: quick.name, transit_days_min: quick.found.range[0], transit_days_max: quick.found.range[1], unit: `${unit}s`, is_estimate: true, answer: `${level ? `${carrier.name} ${quick.name} and ${slow.name} take about the same time` : `${carrier.name} ${quick.name} is faster`}${ends?.[0] && ends[1] ? `, ${ends[0].name} to ${ends[1].name}` : ""}: it takes ${span(quick.found.range, unit)}, and ${slow.name} takes ${span(slow.found.range, unit)}. These are estimates from published service times.` };
    }
  }
  const parts = stages(text);
  if (parts) return summed(parts, { text, start, due, ends, carrier });
  const rivals = CARRIERS.filter(({ said }) => said.test(question || text));
  if (rivals.length > 1 && !(rivals.length === 2 && /^DHL/.test(rivals[0].name) && /^DHL/.test(rivals[1].name)) && /\b(?:or|vs|versus|compare\w*|faster|quicker|between|than)\b/i.test(text)) return sideBySide(rivals, text, ends);

  let range; let unit = "business day"; let who; let note = ""; let others = [];
  const [from, to] = ends ?? [null, null];
  const origin = from?.country ?? carrier?.from ?? to?.country ?? null;
  const home = to ? origin === to.country : true;
  const miles = from && to ? milesBetween(from, to) : null;
  if (stated && start && !(ends && !/\bquot|\bpublish|\bestimat|\btakes?\b|\bservice\b|\bpromis/i.test(text))) {
    range = stated[3] === undefined && /^\d+$/.test(stated[2] ?? "") || stated.length > 3 ? [Number(stated[1]), Number(stated[2])] : [Number(stated[1]), Number(stated[1])];
    unit = /calendar/i.test(stated[0] + (stated[3] ?? stated[2] ?? "")) || !/business|working/i.test(text) ? "day" : "business day";
    who = carrier?.name ?? null;
  } else if (carrier && !freight) {
    if (!to && !/\b(?:domestic|ground|within|overnight|next[- ]day|(?:2|3|2nd|second|two|three)[- ]?day|tracked|special delivery|prime|saver|expedited|international|worldwide|media mail|advantage|priority|express|standard|economy)\b/i.test(text) && topic) return { answer: topic[1] };
    const inside = to ? home : !/\binternational|\bworldwide|\babroad|\boverseas/i.test(text);
    const found = pick(carrier, text, inside, miles, origin, to?.country) ?? pick(carrier, text, !inside, miles, origin, to?.country);
    who = nameOf(carrier, found.service);
    range = [...found.range];
    unit = carrier.calendar ? "day" : "business day";
    others = found.others;
    if (inside && from?.country === "US" && (away(from) !== away(to)) && !/Air|Overnight|Express|Priority|Prime|2Day|3 Day/.test(found.service)) { range = [3, 7]; note = " Alaska and Hawaii take longer than the mainland."; }
    if (carrier.from && from && to && from.country !== carrier.from && to.country !== carrier.from && !/^(?:US|DE)$/.test(carrier.from)) note = ` ${carrier.name} normally collects in ${countryName(carrier.from)}, so check that it serves this route.`;
    if (!home && !(UNION.includes(origin) && UNION.includes(to?.country))) note += " Customs can add 1 to 3 days.";
  } else if (freight || ends) {
    if (!ends || !to) { if (topic) return { answer: topic[1] }; if (!freight) throw badInput("Name the carrier and the route, such as FedEx Ground from Chicago to Miami."); }
    const mode = freight ?? null;
    if (mode?.sea) {
      const [a, b] = [from, to].map((end) => (end ? coastOf(end) : null));
      range = a && b ? seaDays(a, b) : null;
      if (range && from?.wide && /^(?:US|CA)$/.test(from.country) && from.lat === null) range = [Math.min(range[0], seaDays("USW", b)?.[0] ?? 99), Math.max(range[1], seaDays("USW", b)?.[1] ?? 0)];
      if (range && to?.lat === null && /^(?:US|CA)$/.test(to.country)) { const west = seaDays(a, "USW"); if (west) { range = [Math.min(range[0], west[0]), Math.max(range[1], west[1])]; note = ` The west coast takes ${west[0]} to ${west[1]} days and the east coast ${seaDays(a, "USE").join(" to ")}.`; } }
      range ??= [14, 50];
      unit = "day";
      who = `${line ? `${line} ` : ""}Ocean freight`.replace(/ Ocean/, " ocean");
      if ([a, b].some((one) => /^(?:EA|SEA|SAS|GULF)$/.test(one)) && [a, b].some((one) => /^(?:EUN|MED)$/.test(one))) note += " Most lines still sail round the Cape of Good Hope, which adds 10 to 14 days to the Suez time.";
      note += ` ${mode.note}`;
    } else if (mode) {
      const land = Boolean(from && to && from.country !== to.country && [from, to].some((end) => /^(?:CN|KZ)$/.test(end.country)) && [from, to].some((end) => EUROPE.includes(end.country)));
      range = mode.days(miles, { same: Boolean(from && to && from.country === to.country), land });
      unit = /Rail|Air/.test(mode.name) ? "day" : "business day";
      who = mode.name;
      note = ` ${mode.note}`;
    } else {
      // No carrier named: the usual parcel times, standard first.
      const inEurope = EUROPE.includes(origin) && EUROPE.includes(to.country);
      const express = /\bexpress\b|\bovernight\b|\bair\b|\bcourier\b|\bpriority\b/i.test(text);
      const isle = home && origin === "US" && from && away(from) !== away(to);
      range = isle && !express ? [3, 7] : home ? (express ? [1, 2] : miles === null ? [1, 5] : miles <= 500 ? [1, 3] : [2, 5]) : express ? abroad("express", origin, to.country) : inEurope ? [2, 6] : [6, 15];
      who = `${express ? "Express courier" : "Standard parcel"} delivery`;
      others = home ? [] : [["express courier", abroad("express", origin, to.country)], ...(coastOf(to) && from && !(inEurope || (NORTH.includes(origin) && NORTH.includes(to.country))) && (miles === null || miles > 1500) && coastOf(from) && seaDays(coastOf(from), coastOf(to)) ? [["sea freight, port to port, in calendar days", seaDays(coastOf(from), coastOf(to))]] : [])].slice(express ? 1 : 0);
      if (!home && !(UNION.includes(origin) && UNION.includes(to.country))) note = " Customs can add 1 to 3 days.";
    }
  } else {
    if (topic) return { answer: topic[1] };
    throw badInput("Name the carrier and the route, such as FedEx Ground from Chicago to Miami.");
  }

  const [low, high] = range;
  // "What is the latest day I can ship?" counts back from the day it is wanted.
  if (due && !start && /\b(?:latest|last day|when (?:should|must|do) (?:i|we)|how late|ship by|by when)\b/i.test(text)) {
    const works = unit === "business day";
    const [safe, tight] = [before(due, high, works), before(due, low, works)];
    return { carrier: carrier?.name ?? line ?? null, service: who, transit_days_min: low, transit_days_max: high, unit: `${unit}s`, latest_ship_date: safe, is_estimate: true, answer: `Ship by ${longDate(safe)} to have it by ${longDate(due)}. ${who} usually takes ${span(range, unit)}, so that date leaves room for the slowest usual time${safe === tight ? "" : `, while ${longDate(tight)} works only if it takes the fastest`}.${note} Hand it over before the cut-off time, and leave a spare day around holidays.`.replace(/\s+/g, " ") };
  }
  const working = unit === "business day";
  const path = from && to ? (from === to ? `within ${to.name}` : `${from.name} to ${to.name}`) : to ? `to ${to.name}` : null;
  const arrive = start ? [after(start, low, working), after(start, high, working)] : null;
  let lead = "";
  let verdict = "";
  if (due) {
    const base = arrive ?? [after(today, low, working), after(today, high, working)];
    const asks = /\?/.test(text) && /\b(?:will|can|could|should|does|is|would|make it|in time|arrive|get)\b/i.test(text);
    verdict = base[1] <= due ? "It should arrive in time" : base[0] > due ? "It won't arrive in time at the usual speed" : "It could arrive in time, but only at the faster end";
    lead = asks ? `${base[1] <= due ? "Yes" : base[0] > due ? "No" : "Maybe"}. ` : "";
    verdict = ` ${verdict}: ${longDate(due)} against ${base[0] === base[1] ? longDate(base[0]) : `${longDate(base[0])} to ${longDate(base[1])}`}${arrive ? "" : ", if it ships today"}.`;
  } else if (/^\W*(?:will|can|is|does|would|could)\b[^?]*\b(?:within|in|under|less than)\s+(\d+)\s+(?:business |working |calendar )?days?\b[^?]*\?/i.test(question)) {
    const limit = Number(question.match(/\b(?:within|in|under|less than)\s+(\d+)\s+(?:business |working |calendar )?days?\b/i)[1]);
    lead = high <= limit ? "Yes. " : low > limit ? "No. " : "Maybe. ";
  }
  // A quoted transit time is checked against the usual one.
  if (!lead && !start && promise && /\?/.test(text) && /\b(?:right|true|correct|accurate|realistic|reasonable|normal|valid|verify|confirm|match\w*|consistent|plausible|legit\w*|possible|believable|sound)\b/i.test(text)) {
    const [a, b] = promise.range;
    const fits = a <= high && b >= low;
    lead = fits ? (a >= low && b <= high ? "Yes. " : "Mostly. ") : "No. ";
    verdict = ` The quoted ${span(promise.range, promise.working ? "business day" : "day")} ${fits ? (a >= low && b <= high ? "fits that" : b > high ? "overlaps it but allows for more time than usual" : "overlaps it but is a little optimistic") : a > high ? "is slower than the usual time, so it is a cautious figure or a cheaper service" : "is faster than this service normally manages"}.`;
  }
  if (/\bguarante\w*/i.test(text) && carrier) {
    const sure = /Next Day Air|2nd Day Air|3 Day Select|Overnight|2Day|Express Saver|International (?:First|Priority|Economy)|Worldwide|Priority Mail Express|Special Delivery|Priority$|Xpresspost|express24|express48|Express/.test(who);
    note += sure ? ` ${carrier.name} sells it as a day-definite service, though weather, customs and peak season can suspend any refund.` : " It is an estimate that the carrier doesn't back with a refund.";
  }
  const range_text = span(range, unit);
  if (/\bwhy\b/i.test(text) && [from, to].some(away)) note += " Ground parcels for Alaska and Hawaii travel by truck to a port and then by barge or ship, which adds days that an air service avoids.";
  const said = stated && start && !others.length && !note ? `${who ? `${who} is given as` : "The service takes"} ${range_text}` : `${who} usually takes ${range_text}${path ? `, ${path}` : ""}`;
  const dates = arrive ? ` Shipped on ${longDate(start)}, it should arrive ${arrive[0] === arrive[1] ? `on ${longDate(arrive[0])}` : `between ${longDate(arrive[0])} and ${longDate(arrive[1])}`}.` : "";
  const more = others.length ? ` Other choices: ${others.map(([name, days]) => `${name} ${days[0] === days[1] ? days[0] : `${days[0]} to ${days[1]}`}`).join(", ")}${others.some(([name]) => /calendar/.test(name)) ? "" : `, in ${unit}s`}.` : "";
  const long = miles && home ? ` The distance is about ${(Math.round(miles / 10) * 10).toLocaleString("en-US")} miles.` : "";
  return {
    carrier: carrier?.name ?? line ?? null, service: who, route: path, transit_days_min: low, transit_days_max: high, unit: `${unit}s`, earliest_date: arrive?.[0] ?? null, latest_date: arrive?.[1] ?? null, is_estimate: true,
    answer: `${lead}${said}.${dates}${verdict}${long}${more}${note}${working ? " Business days leave out weekends and holidays, and the day it is handed over." : ""} This is an estimate from published service times, not a guarantee.`.replace(/\s+/g, " "),
  };
}
