import { badInput, unavailable } from "../../lib/errors.js";
import { lengths } from "../../lib/duration.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";
import { exactPlace, findPlace } from "../weather/places.js";
import { findCountry, plain } from "../../lib/countries.js";
import { breaksIn, distancesIn, fromFigures, speedIn } from "./figures.js";
import { sayTime, sayTrip, times } from "./clock.js";
import { trainTime } from "./rail.js";

const ROUTER = "routing.openstreetmap.de";
const MAP = "nominatim.openstreetmap.org";
const MILE = 1.609344;
const MODES = [
  ["walk", /\bwalk\w*|\bon foot\b|\bhik(?:e|ing)\b/i, "Walking", "foot"],
  ["cycle", /\bcycl\w*|\bbik(?:e|ing)\b|\bbicycle\b/i, "Cycling", "bike"],
  ["fly", /\bfly(?:ing)?\b(?! (?:in|out|into)\b)|(?<!\b(?:my|our|the|a|m|am|for (?:my|a|the)) )\bflights?\b(?! (?:lands|arrives|leaves|departs|is at|at))|\bplane\b|\bby (?:air|flight)\b/i, "Flying", null],
  ["train", /\btrains?\b|\b(?:by|high-speed) rail\b|\bshinkansen\b|\beurostar\b|\bamtrak\b|\btgv\b/i, "The train", null],
  ["bus", /\b(?:by|take|taking|the|a) (?:bus|coach|metro|subway|tube)\b|\bpublic transport\w*|\btransit\b/i, "Public transport", null],
  ["drive", /./, "Driving", "car"],
];
const NAMED = /\d|\b(?:airport|station|terminal|street|st|road|rd|avenue|ave|boulevard|blvd|lane|drive|highway|university|college|hospital|stadium|tower|museum|hotel|mall|square|bridge|park|beach|port|castle|palace|cathedral|disney\w*|arena|cent(?:er|re)|factory|campus|office|zoo|[A-Z]{3})\b/;
const AIRPORTS = { JFK: "John F Kennedy International Airport", LHR: "Heathrow Airport", LAX: "Los Angeles International Airport", SFO: "San Francisco International Airport", ORD: "O'Hare International Airport", EWR: "Newark Liberty International Airport", LGA: "LaGuardia Airport", LGW: "Gatwick Airport", CDG: "Charles de Gaulle Airport", ATL: "Hartsfield-Jackson Atlanta International Airport", DFW: "Dallas Fort Worth International Airport", MIA: "Miami International Airport", SEA: "Seattle-Tacoma International Airport", BOS: "Logan International Airport", AMS: "Amsterdam Airport Schiphol", FRA: "Frankfurt Airport", DXB: "Dubai International Airport", LOS: "Murtala Muhammed International Airport" };
const toRad = (value) => (value * Math.PI) / 180;
export function crow(a, b) {
  const h = Math.sin(toRad(b.lat - a.lat) / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(toRad(b.lon - a.lon) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h));
}
const tidy = (text) => text.replace(/\s+/g, " ").replace(/^[\s,.:;'"]+|[\s,.:;'"?!]+$/g, "").replace(/^(?:from|to|the city of|city of|downtown|my (?:home|house|office) in|our \w+ in)\s+/i, "").trim();

async function onMap(text) {
  const { data } = await whenFree(() => fetchJson(`https://${MAP}/search?${new URLSearchParams({ q: text, format: "jsonv2", limit: "1", "accept-language": "en" })}`, { hosts: [MAP], name: "OpenStreetMap", timeoutMs: 8000, cf: edgeCache(604_800) }), [1200]);
  const [one] = Array.isArray(data) ? data : [];
  if (!one) return null;
  const parts = one.display_name.split(", ");
  // A map name with none of the words asked for, such as a school in the district, would mislead.
  const asked = plain(text.split(",")[0]).split(" ").filter((word) => word.length > 3);
  if (asked.length && !asked.some((word) => plain(one.name ?? "").includes(word))) return { label: [text.split(",")[0], parts.at(-1)].join(", ").slice(0, 120), lat: Number(one.lat), lon: Number(one.lon) };
  return { label: [...new Set([one.name || parts.slice(0, 2).join(" "), parts.at(-1)])].join(", ").slice(0, 120), lat: Number(one.lat), lon: Number(one.lon), known: Number(one.importance) || 0 };
}
// A town's name can be found in several countries. Two ends far apart, with the second
// named alone, are looked up again in the first one's country.
async function nearby(from, text, found) {
  const land = from.label.split(", ").at(-1);
  if (/,/.test(text) || found.label.endsWith(land) || crow(from, found) < 2500) return found;
  const one = await onMap(`${tidy(text)}, ${land}`).catch(() => null);
  return one && one.known > 0.5 && one.label.endsWith(land) && plain(one.label.split(",")[0]).includes(plain(tidy(text))) && crow(from, one) < 1500 ? one : found;
}
export async function placeOf(raw) {
  const text = tidy(raw);
  if (!/[\p{L}\d]/u.test(text)) return null;
  if (/-?\d{1,2}\.\d+\s*°?\s*[NS]?\s*[,; ]\s*-?\d{1,3}\.\d+/i.test(text)) return findPlace(text);
  const code = text.match(/^([A-Z]{3})(?: airport)?$/)?.[1];
  if (AIRPORTS[code]) return onMap(AIRPORTS[code]);
  const town = NAMED.test(text) ? null : exactPlace(text);
  return town ?? (await onMap(text)) ?? exactPlace(text);
}

async function route(stops, profile) {
  const path = stops.map(({ lat, lon }) => `${lon.toFixed(5)},${lat.toFixed(5)}`).join(";");
  const { data } = await whenFree(() => fetchJson(`https://${ROUTER}/routed-${profile}/route/v1/driving/${path}?overview=false`, { hosts: [ROUTER], name: "The route service", timeoutMs: 15_000, missing: [400, 404], cf: edgeCache(604_800) }), [1200, 2500, 5000]);
  const best = data?.routes?.[0];
  if (!best || data.waypoints?.some(({ distance }) => distance > 25_000)) return null;
  return { seconds: best.duration, km: best.distance / 1000, legs: best.legs.map(({ duration, distance }) => ({ seconds: duration, km: distance / 1000 })) };
}

// The route service assumes free roads and the same habits everywhere. These set its
// times against usual trips in each country.
const PACE = { US: 0.84, CA: 0.85, AU: 0.88, NZ: 1, GB: 0.95, IE: 0.95, ES: 0.9, IT: 0.95, FR: 0.93, PT: 0.93, ZA: 0.92, SA: 0.88, AE: 0.92, NG: 1.35, GH: 1.35, KE: 1.3, UG: 1.35, TZ: 1.3, ET: 1.35, CM: 1.35, CI: 1.2, SN: 1.2, IN: 1.35, PK: 1.25, BD: 1.6, NP: 1.6, ID: 1.2, PH: 1.35, VN: 1.25, EG: 1.1, MA: 1.05, CO: 1.2, PE: 1.15, BO: 1.2 };
export function paced(seconds, km, profile, lands = []) {
  if (profile !== "car") return seconds;
  const known = lands.map((land) => PACE[land] ?? 0.97);
  const far = known.length ? known.reduce((sum, one) => sum + one, 0) / known.length : 0.97;
  // Town driving is slowed by lights and queues, and long trips by neither.
  const near = Math.max(1.4, far);
  const share = Math.min(1, Math.max(0, (km - 30) / 70));
  return seconds * (near + (far - near) * share);
}
const landOf = ({ label }) => findCountry(plain(label.split(", ").at(-1)));
const CONTINENT = "FR BE NL LU DE CH AT IT ES PT DK CZ SK PL HU SI HR MC AD LI SM".split(" ");
const TUNNEL = { GB: { label: "Folkestone, United Kingdom", lat: 51.0953, lon: 1.1213 }, FR: { label: "Calais, France", lat: 50.9253, lon: 1.8118 } };

// A whole trip. Between Britain and the continent it goes by the Channel Tunnel shuttle.
async function whole(places, profile) {
  const lands = places.map(landOf);
  const cross = places.findIndex((_, at) => at > 0 && ((lands[at - 1] === "GB" && CONTINENT.includes(lands[at])) || (lands[at] === "GB" && CONTINENT.includes(lands[at - 1]))));
  const parts = cross > 0 && profile === "car" ? [[...places.slice(0, cross), TUNNEL[lands[cross - 1] === "GB" ? "GB" : "FR"]], [TUNNEL[lands[cross - 1] === "GB" ? "FR" : "GB"], ...places.slice(cross)]] : [places];
  const found = [];
  for (const part of parts) { const one = await route(part, profile); if (!one) return null; found.push({ ...one, places: part }); }
  const seconds = found.reduce((sum, one) => sum + one.legs.reduce((all, leg, at) => all + (leg.seconds ? paced(leg.seconds, leg.km, profile, [landOf(one.places[at]), landOf(one.places[at + 1])].filter(Boolean)) : 0), 0), 0);
  return { seconds: seconds + (parts.length > 1 ? 4500 : 0), km: found.reduce((sum, one) => sum + one.km, 0) + (parts.length > 1 ? 50 : 0), tunnel: parts.length > 1 };
}

const UNTIL = "(?=\\s*(?:$|[.?!;\\n]|,?\\s+(?:by|via|with|if|when|at|in|on|leaving|departing|starting|how|and how|and what|take|takes|is|be|using|for|and (?:then )?(?:on|back)|before|around|under|within|without|during|then|stopping|today|tomorrow|this|next)\\b))";
function ends(origin, destination, question) {
  const both = question.match(new RegExp(`\\b[Ff]rom\\s+(.{2,70}?)\\s+to\\s+(.{2,70}?)${UNTIL}`)) ?? question.match(/\bbetween\s+(.{2,60}?)\s+and\s+(.{2,60}?)(?=\s*(?:$|[.?!;,]))/i);
  return [origin || both?.[1], destination || both?.[2]];
}
function stopsIn(text) {
  const match = text.match(/\b(?:via|through|stop(?:ping|s)?(?: off)?(?: \w+){0,3}? (?:in|at)|passing through)\s+((?:the )?\p{Lu}[\p{L}'.-]*(?: \p{Lu}[\p{L}'.-]*){0,3}(?:(?:, | and |, and )\p{Lu}[\p{L}'.-]*(?: \p{Lu}[\p{L}'.-]*){0,2}){0,2})/u);
  return match ? match[1].split(/,\s*(?:and\s+)?|\s+and\s+/).filter(Boolean).slice(0, 3) : [];
}
const sizes = (km) => `${km < 10 ? Math.round(km * 10) / 10 : Math.round(km).toLocaleString("en-US")} km (${km < 16 ? Math.round((km / MILE) * 10) / 10 : Math.round(km / MILE).toLocaleString("en-US")} miles)`;

export async function tripTime({ origin = "", destination = "", question = "" }) {
  const halves = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  const text = (question || `${origin} to ${destination}`).replace(/\b(\d{1,2}|one|two|three|four|five|six)(?: and a half|½| ½)[- ]hours?\b/gi, (_, count) => `${(halves[count.toLowerCase()] ?? Number(count)) + 0.5} hours`);
  const [from, to] = ends(origin, destination, question);
  const given = (speedIn(text) || (distancesIn(text).length && !/\bhow (?:long|far)\b/i.test(text))) && fromFigures(text);
  if (given) return { origin: origin || null, destination: destination || null, mode: null, ...given };
  if (!from || !to) throw badInput("Send an origin and a destination, such as Lagos and Ibadan.");
  const wanted = MODES.filter(([name, pattern]) => name !== "drive" && pattern.test(text));
  const drives = /\bdriv\w*|\bcar\b|\btaxi\b|\broad\b|\btruck\b/i.test(text);
  const modes = [...(drives || !wanted.length ? [MODES.at(-1)] : []), ...wanted].slice(0, 3);

  const stops = stopsIn(text).filter((name) => tidy(name) !== tidy(from) && tidy(name) !== tidy(to));
  const places = await Promise.all([from, ...stops, to].map(placeOf));
  const lost = [from, ...stops, to].find((_, at) => !places[at]);
  if (lost) throw badInput(`I couldn't find ${tidy(lost).slice(0, 60)} on the map. Add its city and country.`);
  if (!stops.length) {
    const [near, far] = await Promise.all([nearby(places[0], to, places[1]), nearby(places[1], from, places[0])]);
    if (near !== places[1]) places[1] = near; else places[0] = far;
  }
  const [start, end] = [places[0], places.at(-1)];
  const line = crow(start, end);
  const name = `${start.label} to ${end.label}${stops.length ? ` by way of ${places.slice(1, -1).map(({ label }) => label.split(",")[0]).join(" and ")}` : ""}`;

  const trips = await Promise.all(modes.map(async ([mode, , said, profile]) => {
    if (mode === "fly") return { mode, said, km: line, seconds: (line / 800) * 3600 + 1800, air: true };
    const rail = mode === "train" && !stops.length ? trainTime(start.label, end.label) : null;
    if (rail) return { mode, said, km: line, seconds: rail, rail: true };
    let found;
    // With the route service away, the straight line and usual speeds give an estimate.
    try { found = await whole(places, profile ?? "car"); } catch (error) {
      if (error.status !== 503) throw error;
      const km = places.slice(1).reduce((sum, place, at) => sum + crow(places[at], place), 0) * 1.3;
      const speed = profile === "foot" ? 4.8 : profile === "bike" ? 16 : km < 40 ? 35 : km < 150 ? 65 : 85;
      found = { km, seconds: (km / speed) * 3600, rough: true };
    }
    if (!found) return { mode, said, none: true };
    return { mode, said, km: found.km, tunnel: found.tunnel, rough: found.rough, seconds: mode === "bus" ? found.seconds * 1.35 : mode === "train" ? (found.km / 85) * 3600 + 600 : found.seconds, guess: mode === "bus" || mode === "train" };
  }));
  const [first] = trips;
  const base = { origin: start.label, destination: end.label, mode: first.mode };
  if (first.none) return { ...base, duration: null, distance_km: Math.round(line), answer: `There is no road route from ${name}, because water or a gap in the road network lies between them. They are ${sizes(line)} apart in a straight line, which is about ${sayTrip((line / 800) * 3600 + 1800)} in the air.` };

  const rest = breaksIn(text, first.seconds);
  const total = first.seconds + rest;
  const { leave, arrive } = times(text);
  const { answer: lead, extra } = asked({ text, question, total, first, trips, leave, arrive });
  const long = first.mode === "drive" && first.seconds > 5 * 3600;
  const slow = first.mode === "drive" ? ` That is without heavy traffic${long ? " or rest stops, so allow" : ", so allow"} up to about ${sayTrip(total * (long ? 1.2 : first.km < 40 ? 1.5 : 1.25))}${long ? " with breaks" : " at busy times"}.` : first.air ? " That is time in the air. Add about 2 to 3 hours for the airport." : first.rail ? " That is the usual time of the fastest direct trains. Slower services take longer, and stations add time at each end." : first.guess ? " I don't have timetables, so that is an estimate from the road distance. Check the operator for departures." : "";
  const core = `${first.said} from ${name} takes about ${sayTrip(total)}${rest ? `, with ${sayTrip(rest)} of stops counted` : ""}, for ${sizes(first.km)}${first.air || first.rail ? " in a straight line" : ""}.`;
  const others = trips.slice(1).map((trip) => (trip.none ? `${trip.said} isn't possible.` : `${trip.said} takes about ${sayTrip(trip.seconds)}${trip.air ? " in the air" : ""}.`)).join(" ");
  return { ...base, duration: Math.round(total), distance_km: Math.round(first.km * 10) / 10, distance_miles: Math.round((first.km / MILE) * 10) / 10, ...extra, answer: `${lead}${core}${others ? ` ${others}` : ""}${first.rough ? " That is an estimate from the distance, because the route service is busy." : ""}${first.tunnel ? " That goes by the Channel Tunnel shuttle, with about 75 minutes counted for loading and crossing." : ""}${slow}`.replace(/\s+/g, " ") };
}

const five = (minutes) => Math.round(minutes / 5) * 5;
// What the question wants beyond the time itself: a clock time, a check or a comparison.
function asked({ text, question, total, first, trips, leave, arrive }) {
  const minutes = total / 60;
  const wants = question.split(/(?<=[.!?])\s+/).filter((part) => /\?/.test(part)).at(-1) ?? question;
  const yesNo = /^\W*(?:can|could|will|would|is|does|do|should|am|are)\b/i.test(wants);
  if (leave && arrive) {
    const due = arrive.at + (arrive.at < leave.at ? 1440 : 0);
    const eta = five(leave.at + minutes);
    const spare = Math.round((due - eta) / 5) * 5;
    return { answer: `${yesNo || /\bmake it\b|\bin time\b|\bon time\b/i.test(wants) ? (spare > minutes * 0.15 ? "Yes. " : spare >= 0 ? "Only just. " : "No. ") : ""}Leaving at ${sayTime(leave.at, leave.long)} gets you there at about ${sayTime(eta, leave.long)}, ${sayTrip(Math.abs(spare) * 60)} ${spare >= 0 ? "before" : "after"} ${sayTime(arrive.at, arrive.long)}. `, extra: { arrival: sayTime(eta, leave.long) } };
  }
  // A flight needs time at the airport as well.
  const early = /\bflight\b/i.test(text) ? 120 : 0;
  if (arrive) { const go = sayTime(five(arrive.at - minutes - early), arrive.long); return { answer: `Leave by about ${go} ${early ? `to have 2 hours at the airport before ${sayTime(arrive.at, arrive.long)}` : `to be there at ${sayTime(arrive.at, arrive.long)}`}, and earlier if traffic is likely. `, extra: { departure: go } }; }
  if (leave) return { answer: `You would arrive at about ${sayTime(five(leave.at + minutes), leave.long)}, on the clock of the place you leave from. `, extra: { arrival: sayTime(five(leave.at + minutes), leave.long) } };
  if (trips.length > 1 && trips.every((trip) => !trip.none) && /\b(?:or|vs|versus|faster|quicker|than|compare\w*)\b/i.test(text)) {
    const door = (trip) => trip.seconds + (trip.air ? 9000 : 0);
    const best = [...trips].sort((a, b) => door(a) - door(b))[0];
    return { answer: `${best.said} is faster${best.air || trips.some((trip) => trip.air) ? " door to door, with about 2 and a half hours counted for the airport" : ""}. `, extra: {} };
  }
  const daily = text.match(/\b(\d{1,2}(?:\.\d+)?)[- ]?(?:hours?|hrs?|h)\b[^.?!,]{0,20}?\b(?:a|per|each|every) day\b/i);
  if (daily && Number(daily[1]) > 0 && Number(daily[1]) <= 24) {
    const days = Math.ceil(total / 3600 / Number(daily[1]) - 0.05);
    return { answer: `It takes ${days} ${days === 1 ? "day" : "days"} at ${daily[1]} hours a day. `, extra: { days } };
  }
  const claim = lengths(text).filter(({ seconds, at }) => seconds >= 60 && !/\b(?:break|stop|rest|delay)/i.test(text.slice(at, at + 40))).at(0);
  if (claim && /\?|\b(?:verify|confirm|check)\b/i.test(text)) {
    const within = /\b(?:in|within|under|less than|at most|no more than)\s+(?:about )?$/i.test(text.slice(Math.max(0, claim.at - 14), claim.at));
    const more = /\b(?:more than|over|longer than|at least)\s+$/i.test(text.slice(Math.max(0, claim.at - 14), claim.at));
    const ratio = total / claim.seconds;
    const right = more ? total > claim.seconds : within ? ratio <= 1.03 : ratio > 0.8 && ratio < 1.22;
    return { answer: `${right ? "Yes. " : "No. "}`, extra: {} };
  }
  return { answer: "", extra: {} };
}
