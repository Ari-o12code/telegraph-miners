import { badInput } from "../../lib/errors.js";
import { countryName } from "../../lib/countries.js";
import { NETWORKS, PHONE } from "./carriers.js";
import { NAMES, readArea } from "./areas.js";
import { WEEKEND } from "../arrivals/judge.js";

const has = (list, code) => Boolean(list) && (list === "*" || list.split(" ").includes(code));
const say = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
const TERRITORY = /^(?:PR|VI|GU|AS|MP)$/;
const WHERE = { GB: "the United Kingdom", US: "the United States", ...NAMES };
const land = (code) => (code === "US" ? "the United States" : TERRITORY.test(code) ? NAMES[code] : /^(?:NL|PH|AE|CZ|GB)$/.test(code) ? `the ${countryName(code)?.replace(/^the /i, "")}` : countryName(code) ?? code);

// Areas written out in the question: "serves 30000-30399 and 31100-31199, is 30418 covered?"
export function givenArea(text) {
  const ranges = [...text.matchAll(/(?<!\d)(\d{3,6})\s*(?:-|–|to|through|thru)\s*(\d{3,6})(?!\d)/g)].map((match) => ({ low: match[1], high: match[2], at: match.index, end: match.index + match[0].length })).filter(({ low, high }) => low.length === high.length && low < high);
  const codes = [...text.matchAll(/(?<![\d-–])(\d{3,6})(?![\d-–]|,\d|\s*(?:km|miles?|kg|lbs?|parcels?|days?|%))/g)].map((match) => ({ code: match[1], at: match.index })).filter(({ code, at }) => (code.length >= 5 || ranges.some(({ low }) => low.length === code.length)) && !ranges.some((range) => at >= range.at && at < range.end));
  if (ranges.length && codes.length) {
    const rows = codes.map(({ code }) => { const range = ranges.find(({ low, high }) => code.slice(0, low.length) >= low && code.slice(0, low.length) <= high); return { code, range }; });
    const inside = rows.filter(({ range }) => range);
    const list = rows.map(({ code, range }) => (range ? `${code} is inside ${range.low} to ${range.high}` : `${code} is outside ${say(ranges.map(({ low, high }) => `${low} to ${high}`))}`)).join(", and ");
    return { serviceable: inside.length === rows.length, answer: `${inside.length === rows.length ? "Yes" : inside.length ? "Only partly" : "No"}. ${list}.` };
  }
  const listed = text.match(/\b(?:serves?|covers?|coverage|delivers? to|service area|zips?|postcodes?|pincodes?|states?)\b[^.?!]*?((?:\b[A-Z\d]{2,6}\b,?\s*(?:and\s+|or\s+)?){3,})[.;]/);
  const asked = text.match(/\b(?:[Ii]s|[Dd]oes|[Dd]o|[Cc]an|[Ww]ill|[Aa]re)\b[^?]*?\b([A-Z]{2}|\d{5,6})\b[^?]*\?/);
  if (listed && asked && text.indexOf(asked[0]) > text.indexOf(listed[0])) {
    const list = listed[1].match(/[A-Z\d]{2,6}/g);
    if (list.length >= 3 && list.some((one) => one.length === asked[1].length)) { const inside = list.includes(asked[1]); return { serviceable: inside, answer: `${inside ? "Yes" : "No"}. ${asked[1]} ${inside ? "is" : "isn't"} on the list of areas served: ${say(list)}.` }; }
  }
  const radius = text.match(/\b(?:within|radius of|up to|reach\w*(?: up to)?|limit(?: is| of)?)\s*(?:a )?(\d+(?:\.\d+)?)[ -]*(miles?|mi|km|kilomet(?:er|re)s?)\b/i) ?? text.match(/\b(\d+(?:\.\d+)?)[ -]*(miles?|mi|km|kilomet(?:er|re)s?)[ -](?:radius|limit|zone)\b/i);
  if (radius) {
    const others = [...text.matchAll(/\b(\d+(?:\.\d+)?)\s*(miles?|mi|km|kilomet(?:er|re)s?)\b/gi)].filter((match) => match.index < radius.index || match.index >= radius.index + radius[0].length);
    if (others.length) {
      const inKm = (value, unit) => Number(value) * (/^k/i.test(unit) ? 1 : 1.609344);
      const limit = inKm(radius[1], radius[2]);
      const rows = others.map(([, value, unit]) => ({ say: `${value} ${/^k/i.test(unit) ? "km" : "miles"}`, inside: inKm(value, unit) <= limit }));
      const yes = rows.every((row) => row.inside);
      return { serviceable: yes, answer: `${yes ? "Yes" : rows.some((row) => row.inside) ? "Only partly" : "No"}. The limit is ${radius[1]} ${/^k/i.test(radius[2]) ? "km" : "miles"}, and ${rows.map((row) => `${row.say} is ${row.inside ? "inside" : "outside"} it`).join(", while ")}.` };
    }
  }
  return null;
}

const TOPICS = [
  [/\b(?:remote|extended|delivery) area\b[^?]*\b(?:surcharge|fee|charge|mean|what)|\bwhat\b[^?]*\b(?:remote|extended) area/i, "A remote or extended area is a place that a carrier serves less often, such as a rural ZIP code, an island or a mountain town. The carrier still delivers there, but it adds a surcharge and a day or more, and it may leave out guarantees and Saturday delivery."],
  [/\bhow\b[^?]*\b(?:check|find out|know|tell|verify|confirm|look up)\b/i, "Enter the full address or postal code in the carrier's own service finder or rate tool, because coverage is set by postal code and service level. Check the street address and not only the city, whether it is a PO Box or military address, and whether delivery there carries a surcharge."],
  [/\b(?:why)\b[^?]*\b(?:not|n't|can'?t|refus\w*|unserv\w*|won'?t|doesn'?t)\b/i, "A carrier can call an address unserviceable because it is a PO Box or military address, sits outside its network, is under a sanction or a service suspension, can't be matched in its address database, or has safety or access limits. The postal service is usually the fallback, because it has to serve every address."],
  [/\bwhat\b[^?]*\b(?:serviceab\w*|coverage|service area)\b[^?]*\bmean|\bdefin\w*|\bdifference\b/i, "Serviceability is whether a carrier picks up from or delivers to an address, and with which services. A carrier can serve an area with ground delivery but not with next-day air, so check the service as well as the place."],
];

function one(network, area) {
  const { country, state, military, box, remote } = area;
  const place = area.label;
  const base = { carrier: network.name, area: place };
  if (area.invalid) return { ...base, serviceable: false, services: [], found: false, answer: `${place} isn't a valid US ZIP code, so no carrier delivers there. Check the digits.` };
  if (box && !country) return { ...base, serviceable: /^(?:USPS|Royal Mail|Canada Post|Australia Post|DHL eCommerce)$/.test(network.name), services: [], answer: `${/^(?:USPS|Royal Mail|Canada Post|Australia Post)$/.test(network.name) ? "Yes. " : /exception|can reach/.test(network.box ?? "") ? "Mostly not. " : "No. "}${network.box ?? `${network.name} needs a street address, so a PO Box can't be used.`}` };
  if (military) {
    const yes = network.name === "USPS" || network.name === "DHL eCommerce";
    return { ...base, serviceable: yes, services: yes ? network.far ?? ["Expedited"] : [], answer: `${yes ? "Yes" : "No"}. ${network.military ?? `${network.name} doesn't deliver to military addresses. USPS does, at domestic prices.`} ${place[0].toUpperCase()}${place.slice(1)} is what was checked.` };
  }
  if (has(network.never, country)) {
    const why = network.name === "USPS" ? /^(?:RU|BY|KP)$/.test(country) ? "Only limited mail, or none, is accepted for it now" : "USPS lists mail to it as suspended because there is no transport" : "Its service there is suspended or barred by sanctions";
    return { ...base, serviceable: false, services: [], answer: `No. ${network.name} doesn't deliver parcels to ${place} at present. ${why}. Suspensions change, so check the carrier's service alerts before shipping.` };
  }
  const here = has(network.home, country);
  const part = network.some?.[country];
  if (part?.[1] && state && !part[1].split(" ").includes(state)) return { ...base, serviceable: false, services: [], answer: `No. ${network.name} covers ${part[0]}, and ${NAMES[state] ?? place} isn't among them. UPS, FedEx and USPS all deliver there.` };
  if (!here && !network.world) return { ...base, serviceable: false, services: [], answer: `No. ${network.name} delivers in ${say(network.home.split(" ").slice(0, 8).map(land))}${network.home.split(" ").length > 8 ? " and a few other countries" : ""}, and ${place} is outside that network.` };
  const distant = /^(?:AK|HI)$/.test(state ?? "") || TERRITORY.test(country);
  if (distant && country !== "US" && network.freight && !here) return { ...base, serviceable: false, services: [], answer: `No. ${network.name} doesn't run its own trucks to ${place}. Freight goes there by barge or air through a partner.` };
  let services = here ? [...network.inside] : [...network.abroad];
  if (distant && here && (network.far ?? network.island)) services = network.far;
  else if (distant && !here && country !== "US" && network.name === "UPS") services = ["Next Day Air", "2nd Day Air"];
  const notes = [];
  if (box) {
    const yes = /^(?:USPS|Royal Mail|Canada Post|Australia Post)$/.test(network.name);
    if (!yes) return { ...base, serviceable: /exception|can reach|takes a PO Box/.test(network.box ?? ""), services: network.name === "UPS" ? ["Ground Saver"] : network.name === "FedEx" ? ["Ground Economy"] : [], answer: `${/exception|can reach/.test(network.box ?? "") ? "Only in part" : "No"}. ${network.box ?? `${network.name} needs a street address, so a PO Box can't be used.`} ${network.name} does serve street addresses in ${place.replace(/^ZIP (\d+), in /, "ZIP $1 in ")}.` };
    notes.push(network.box);
  }
  if (network.notes?.[country]) notes.push(network.notes[country]);
  if (part && !(part[1] && state === null)) notes.push(`It covers ${part[0]}.`);
  if (distant && here) notes.push(`${(NAMES[state ?? country] ?? place).replace(/^the /, "The ")} takes longer than the mainland, and extra charges can apply${network.name === "UPS" ? ". Ground Saver doesn't go there" : ""}.`);
  if (!here) notes.push(network.home.split(" ").length < 4 && !/^UPS$/.test(network.name) ? `That is for parcels it collects in ${land(network.home.split(" ")[0])}, and the local postal service or a partner usually makes the delivery.` : "");
  else if (remote || area.rural) notes.push(network.everywhere ?? network.remote ?? "It counts as a remote area, so expect a surcharge and an extra day or two.");
  else if (network.everywhere) notes.push(network.everywhere);
  if (network.partly) notes.push(network.partly);
  if (here && network.saturday && !remote) notes.push(network.saturday);
  if (network.box && !box && /^(?:UPS|FedEx)$/.test(network.name)) notes.push("It needs a street address and not a PO Box.");
  return { ...base, serviceable: true, services, answer: `Yes. ${network.name} delivers to ${place}${here ? "" : ", as an international destination"}. ${services.length ? `Services there include ${say(services.slice(0, 6))}. ` : ""}${notes.join(" ")} Some services depend on the exact street address, so confirm it in the carrier's own tool.`.replace(/\s+/g, " ") };
}

function phone([name, , home, share], area) {
  const yes = has(home, area.country);
  return { carrier: name, area: area.label, serviceable: yes, services: yes ? ["4G", "5G in most cities"] : ["Roaming only"], answer: yes ? `Yes. ${name} runs its own mobile network in ${land(area.country)} and says it reaches about ${share}% of people there, so ${area.label} is very likely covered. Signal indoors and in rural spots varies by street, so check the exact address on the carrier's coverage map.` : `No. ${name} has no network of its own in ${land(area.country)}. Its customers can only roam there.` };
}

// Which of the main carriers reach a place.
function every(area) {
  const usual = NETWORKS.filter((network) => has(network.home, area.country) && !network.freight || (network.world && /^(?:UPS|FedEx|DHL Express)$/.test(network.name)));
  const rows = usual.map((network) => one(network, area));
  const POSTAL = /^(?:USPS|Royal Mail|Canada Post|Australia Post|DHL Paket|DHL eCommerce)$/;
  if (area.box && rows.some((row) => POSTAL.test(row.carrier) && row.serviceable)) {
    const [direct, part] = [rows.filter((row) => row.serviceable && POSTAL.test(row.carrier)), rows.filter((row) => row.serviceable && !POSTAL.test(row.carrier) && row.services.length)];
    const never = rows.filter((row) => !row.serviceable && /^(?:UPS|FedEx|DHL Express|Amazon Logistics|Evri|DPD)$/.test(row.carrier));
    return { carrier: say(direct.map((row) => row.carrier)), area: area.label, serviceable: true, services: direct.map((row) => `${row.carrier}: ${row.services.slice(0, 3).join(", ")}`), answer: `${say(direct.map((row) => row.carrier))} ${direct.length === 1 ? "delivers" : "deliver"} to a PO Box in ${area.label.replace(/^ZIP (\d+), in /, "ZIP $1 in ")}. ${part.length ? `${part.map((row) => `${row.carrier} can reach it only with ${say(row.services)}`).join(", and ")}, which ${part.length === 1 ? "is" : "are"} handed to the post office for the last step. ` : ""}${never.length ? `${say(never.map((row) => row.carrier))} ${never.length === 1 ? "needs" : "need"} a street address. ` : ""}For anything else, use the box holder's street address.` };
  }
  const yes = rows.filter((row) => row.serviceable).slice(0, 8);
  const no = rows.filter((row) => !row.serviceable && /^(?:UPS|FedEx|USPS|DHL Express|Amazon Logistics|Royal Mail|Evri|DPD)$/.test(row.carrier)).slice(0, 4);
  if (!yes.length) return { carrier: null, area: area.label, serviceable: false, services: [], answer: `None of the main carriers deliver to ${area.label} at present. ${no[0]?.answer.replace(/^No\. /, "") ?? ""}`.trim() };
  return { carrier: say(yes.map((row) => row.carrier)), area: area.label, serviceable: true, services: yes.map((row) => `${row.carrier}: ${row.services.slice(0, 3).join(", ")}`), answer: `${say(yes.map((row) => row.carrier))} ${yes.length === 1 ? "delivers" : "deliver"} to ${area.label}. ${no.length ? `${say(no.map((row) => row.carrier))} ${no.length === 1 ? "doesn't" : "don't"}. ` : ""}${area.military ? "USPS charges domestic prices for military addresses." : area.box ? "Only the postal service delivers straight to a PO Box." : "The postal service reaches every address, while couriers can add a surcharge for remote ones."}` };
}

// Saturday and Sunday delivery, as each carrier runs it.
const weekend = (text, names) => {
  const facts = names.map((name) => WEEKEND.find(([pattern]) => pattern.test(name))?.[1]).filter(Boolean);
  return facts.length ? facts.join(" ") : "Weekend delivery depends on the carrier and the service. Many postal services and couriers deliver parcels on Saturday in cities, while express services usually charge extra for it and few run on Sunday.";
};

export function serviceability(asked) {
  const result = covers(asked);
  const said = asked.question || `${asked.carrier ?? ""} ${asked.area ?? ""}`;
  if (typeof result.serviceable !== "boolean" || !result.carrier) return result;
  const place = readArea(asked.area ?? "", said);
  if (/\b(?:saturdays?|sundays?|weekends?)\b/i.test(said) && result.serviceable && !place?.military) {
    const names = NETWORKS.filter(({ said: pattern }) => pattern.test(said)).map(({ name }) => name);
    const facts = weekend(said, names);
    return { ...result, answer: `${facts} ${result.answer.replace(/^Yes(?:, both)?\. /, "")}` };
  }
  // "Someone says UPS doesn't serve Guam. Is that right?" asks about the claim.
  const denied = /\b(?:doesn'?t|does not|don'?t|do not|can'?t|cannot|won'?t|no longer|never|isn'?t|not)\s+(?:\w+ ){0,3}?(?:serv\w*|deliver\w*|ship\w*|cover\w*|reach\w*|go to|available)\b/i.test(said) && /\b(?:is (?:that|this|it) (?:right|true|correct|so|accurate)|true\?|right\?|correct\?|verify|confirm|claims?|says?|told)\b/i.test(said);
  if (/\b(?:remote|extended|rural)\b[^?]*\?/i.test(said) && result.serviceable && place && !/remote area/i.test(result.answer)) return { ...result, answer: `${result.answer} ${place.remote || /^(?:AK|HI)$/.test(place.state ?? "") ? "Yes, carriers treat it as a remote area, so expect extra days and often a surcharge." : "I have no sign that it is a remote area, though a carrier's surcharge list decides that by postal code."}` };
  if (/\bsame[- ]day\b/i.test(said) && result.serviceable && !result.services.some((name) => /same[- ]day/i.test(name))) return { ...result, answer: `Not as a standard service. ${result.carrier.split(/,| and /)[0]} has no same-day option on its usual list, so a local courier is the way to get that. ${result.answer.replace(/^Yes(?:, both)?\. /, "")}` };
  // A named service that the carrier runs, but not to this place.
  const network = NETWORKS.filter(({ said: pattern }) => pattern.test(said));
  const service = network.length === 1 && result.services?.length ? [...network[0].inside, "Ground"].filter((name) => new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(said)).sort((a, b) => b.length - a.length)[0] : null;
  if (service && network[0].inside.includes(service) && !result.services.some((name) => name.includes(service)) && /^Yes\. /.test(result.answer)) return { ...result, serviceable: false, answer: `Not with ${service}. ${result.answer.replace(/^Yes\. /, "")}` };
  if (denied && /^(?:Yes|No)\. /.test(result.answer)) return { ...result, answer: result.answer.replace(/^(?:Yes|No)\. /, result.serviceable ? "No, that isn't right. " : "Yes, that's right. ") };
  return result;
}

function covers({ carrier = "", area = "", question = "" }) {
  const text = [question, carrier && !question.includes(carrier) ? carrier : "", area && !question.includes(area) ? area : ""].filter(Boolean).join("\n");
  if (!/[\p{L}\d]/u.test(text)) throw badInput("Name the carrier and the address or postal code to check, such as UPS and 60614.");
  const given = givenArea(question || text);
  if (given) return { carrier: carrier || null, area: area || null, services: [], ...given };
  const topic = TOPICS.find(([pattern]) => pattern.test(question || text));
  const found = (source) => NETWORKS.filter(({ said }) => said.test(source));
  let networks = found(carrier);
  if (!networks.length || (/\b(?:or|and|both|vs|versus|which)\b/i.test(question) && found(question).length > networks.length)) networks = found(text);
  // "DHL" alone is the express company, except beside a German address.
  if (networks.length > 1 && networks.some(({ name }) => /^DHL (?:Paket|eCommerce)/.test(name))) networks = networks.filter(({ name }) => name !== "DHL Express");
  const place = readArea(area, question || text);
  const mobile = networks.length ? null : PHONE.find(([, said]) => said.test(carrier)) ?? PHONE.find(([, said]) => said.test(text));
  if (topic && (!place || !networks.length) && !mobile) return { carrier: networks[0]?.name ?? null, area: place?.label ?? null, answer: topic[1] };
  if (!place) { if (topic) return { answer: topic[1] }; if (networks.length) { const [network] = networks; const world = network.world ? " and most other countries" : ""; return { carrier: network.name, area: null, serviceable: null, services: network.inside, answer: `${network.name} delivers in ${network.home === "*" ? "about 220 countries and territories" : `${say(network.home.split(" ").slice(0, 6).map(land))}${world}`}, with ${say(network.inside.slice(0, 5))}. Send the address or postal code to check one place.` }; } throw badInput("Name the carrier and the address or postal code to check, such as UPS and 60614."); }
  if (mobile) return phone(mobile, place);
  if (!networks.length) {
    if (carrier && !/^\W*(?:any|all|which|every|the|main|major|carriers?|couriers?|none|unknown|not (?:given|specified)|general|n\/?a|\s)+\W*$/i.test(carrier) && !/\bwhich\b/i.test(question)) { const all = every(place); return { ...all, carrier, serviceable: null, answer: `I have no coverage record for ${carrier.slice(0, 60)}, so I can't confirm it. ${all.answer}` }; }
    return every(place);
  }
  // Several ZIP codes at once.
  const zips = [...new Set((question || text).match(/(?<![\d-])\d{5}(?![\d-])/g) ?? [])].slice(0, 5);
  if (networks.length === 1 && zips.length > 1 && place.country && /^(?:US|PR|VI|GU|AS|MP)$/.test(place.country)) {
    const rows = zips.map((zip) => ({ zip, row: one(networks[0], readArea(zip, "")) }));
    const [yes, no] = [rows.filter(({ row }) => row.serviceable), rows.filter(({ row }) => !row.serviceable)];
    return { carrier: networks[0].name, area: say(rows.map(({ row }) => row.area)), serviceable: no.length === 0, services: yes[0]?.row.services ?? [], answer: `${no.length === 0 ? `Yes, ${rows.length === 2 ? "both" : "all of them"}` : yes.length ? "Only in part" : "No, none of them"}. ${yes.length ? `${networks[0].name} delivers to ${say(yes.map(({ row }) => row.area))}, with ${say(yes[0].row.services.slice(0, 5))}.` : ""} ${no.map(({ row }) => row.answer.replace(/^No\. /, "")).join(" ")}`.trim() };
  }
  if (networks.length === 1) return one(networks[0], place);
  const rows = networks.slice(0, 4).map((network) => one(network, place));
  const yes = rows.filter((row) => row.serviceable);
  const no = rows.filter((row) => !row.serviceable);
  return { carrier: say(rows.map((row) => row.carrier)), area: place.label, serviceable: yes.length > 0, services: yes.flatMap((row) => row.services.slice(0, 3).map((name) => `${row.carrier} ${name}`)), answer: `${no.length ? `${yes.length ? `${say(yes.map((row) => row.carrier))} ${yes.length === 1 ? "delivers" : "deliver"} to ${place.label}, and ${say(no.map((row) => row.carrier))} ${no.length === 1 ? "doesn't" : "don't"}` : (rows.length === 2 ? `Neither ${rows[0].carrier} nor ${rows[1].carrier} delivers to ${place.label}` : `None of ${say(rows.map((row) => row.carrier))} delivers to ${place.label}`)}. ${no.map((row) => row.answer.replace(/^(?:No|Only in part|Mostly not)\. /, "")).slice(0, 2).join(" ")}` : `Yes. ${say(rows.map((row) => row.carrier))} all deliver to ${place.label}. ${yes.map((row) => `${row.carrier} offers ${say(row.services.slice(0, 3))}`).join(". ")}.`}`.replace("Yes. ", rows.length === 2 && !no.length ? "Yes, both. " : "Yes. ").replace(rows.length === 2 ? " all deliver" : "§", " deliver") };
}
