import { badInput, notCovered, unavailable } from "../../lib/errors.js";
import { fetchText } from "../../lib/upstream.js";
import { SHARED, cityOf, namedAirports } from "./places.js";

const HOST = "nasstatus.faa.gov";
const MAX_AGE_MS = 30 * 60_000;
const FLIGHT = /\b(?:[A-Z]{2}|[A-Z]\d|\d[A-Z]|[A-Z]{3})\s?\d{1,4}\b/;
const NOT_CODES = new Set(["THE", "AND", "FOR", "FAA", "USA", "ANY", "ARE", "OUT", "NOW", "NAS", "GMT", "UTC", "EST", "PST", "CST", "MST", "ETA", "ETD", "WAS", "HAS", "GDP", "AIR", "ALL", "YES", "NOT"]);

const clean = (text) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const tag = (xml, name) => {
  const open = xml.indexOf(`<${name}>`);
  const close = xml.indexOf(`</${name}>`, open);
  return open === -1 || close === -1 ? null : clean(xml.slice(open + name.length + 2, close));
};

export function minutesOf(text) {
  const hours = Number(text?.match(/(\d+)\s*hour/)?.[1] ?? 0);
  const minutes = Number(text?.match(/(\d+)\s*min/)?.[1] ?? 0);
  return hours || minutes ? hours * 60 + minutes : null;
}

// NOTAM times read YYMMDDHHMM.
const notamTime = (text) => Date.UTC(2000 + Number(text.slice(0, 2)), Number(text.slice(2, 4)) - 1, Number(text.slice(4, 6)), Number(text.slice(6, 8)), Number(text.slice(8, 10)));

// Many "closures" only bar some aircraft, such as private jets without a booking.
export function closesAirport(reason, now) {
  if (!/\bAD\s+AP\s+CLSD\b/.test(reason)) return !/\bCLSD\s+TO\b|\bEXC\b/.test(reason);
  if (/\bCLSD\s+(?:TO|EXC)\b/.test(reason)) return false;
  const span = reason.match(/\b(\d{10})-(\d{10})/);
  return !span || (notamTime(span[1]) <= now && now < notamTime(span[2]));
}

const KINDS = [
  [/ground stop/i, "stop"],
  [/ground delay/i, "program"],
  [/arrival|departure/i, "delay"],
  [/clos/i, "closure"],
];

export function parseStatus(xml, now) {
  const updated = Date.parse(tag(xml, "Update_Time") ?? "");
  if (!xml.includes("<AIRPORT_STATUS_INFORMATION>") || !xml.includes("</AIRPORT_STATUS_INFORMATION>") || Number.isNaN(updated)) throw unavailable("The FAA's answer has changed, so I can't read it safely.");
  if (now - updated > MAX_AGE_MS) throw unavailable("The FAA's status feed is out of date, so I can't say how things stand now.");
  const events = [];
  for (const section of xml.split("<Delay_type>").slice(1)) {
    const kind = KINDS.find(([pattern]) => pattern.test(tag(section, "Name") ?? ""))?.[1];
    if (!kind) continue;
    for (const part of section.split("<ARPT>").slice(1)) {
      const code = part.slice(0, part.indexOf("<")).trim();
      const reason = tag(part, "Reason") ?? "not stated";
      if (!/^[A-Z0-9]{3,4}$/.test(code) || (kind === "closure" && !closesAirport(reason, now))) continue;
      const minutes = kind === "program" ? minutesOf(tag(part, "Avg")) : kind === "delay" ? minutesOf(tag(part, "Max")) : null;
      events.push({ code, kind, reason, minutes, direction: part.match(/Type="(\w+)"/)?.[1]?.toLowerCase() ?? null, until: tag(part, "End_Time"), trend: tag(part, "Trend")?.toLowerCase() ?? null });
    }
  }
  return { updated, events };
}

const loadStatus = async (now) => parseStatus((await fetchText(`https://${HOST}/api/airport-status-information`, { name: "The FAA", hosts: [HOST], headers: { accept: "application/xml" } })).text, now);

export function parseStations(text) {
  const listed = text.toUpperCase() === text ? text : text.replace(/\b[a-z]{3}(?:\s*(?:-|–|→|>|\/|to)\s*[a-z]{3})?\b/g, (word) => (word === text.trim() ? word.toUpperCase() : word));
  const codes = [...listed.matchAll(/(?<![A-Za-z0-9])K?([A-Z]{3})(?![A-Za-z0-9])/g)].map(([, code]) => code).filter((code) => !NOT_CODES.has(code));
  const known = codes.filter((code) => cityOf(code));
  const { codes: named, shared } = namedAirports(text);
  const found = [...new Set([...known, ...named])];
  const strange = codes.filter((code) => !cityOf(code));
  if (found.length > 0 && shared && !found.some((code) => SHARED[shared].includes(code))) throw notCovered(`One of those cities has more than one airport. Say which: ${SHARED[shared]}.`);
  if (strange.length > 0) return { found, strange };
  if (found.length === 0 && FLIGHT.test(text)) throw notCovered("I read the FAA's airport status, which doesn't list single flights. Ask about the flight's US airports, for example ATL or JFK-LAX.");
  if (found.length === 0 && shared) throw notCovered(`That city has more than one airport. Say which: ${SHARED[shared]}.`);
  if (found.length === 0) throw badInput("Name a US airport or a route between US airports, for example ATL or JFK-LAX.");
  return { found, strange };
}

const place = (code) => (cityOf(code) ? `${cityOf(code)} (${code})` : code);
const long = (minutes) => (minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`);

function tell({ code, kind, reason, minutes, direction, until, trend }) {
  const why = `, because of ${reason.slice(0, 120)}`;
  if (kind === "closure") return `${place(code)} is closed${why}`;
  if (kind === "stop") return `${place(code)} has a ground stop${until ? ` until ${until}` : ""}${why}`;
  if (kind === "program") return `${place(code)} has a ground delay program${minutes === null ? "" : ` averaging ${long(minutes)}`}${why}`;
  return `${place(code)} has ${direction ?? "flight"} delays${minutes === null ? "" : ` of up to ${long(minutes)}`}${trend ? `, ${trend}` : ""}${why}`;
}

const ORDER = ["closure", "stop", "program", "delay"];
const STATUS = { closure: "closed", stop: "ground stop", program: "delayed", delay: "delayed" };

export async function checkTravel(input, cached, now = Date.now()) {
  const { found, strange } = parseStations(input);
  const { updated, events } = await cached(() => loadStatus(now));
  const listed = strange.filter((code) => events.some((event) => event.code === code));
  const outside = strange.filter((code) => !listed.includes(code));
  const stations = [...found, ...listed];
  if (stations.length > 4) throw badInput("Ask about four airports at most.");

  const active = events.filter(({ code }) => stations.includes(code)).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  // A US problem is enough for a yes. Without one, an airport I can't see may still have trouble.
  if (outside.length > 0 && active.length === 0) throw notCovered(`I cover US airports only, so I can't tell for ${outside.join(" or ")}. Send codes such as ATL or JFK-LAX.`);
  const minutes = active.map((event) => event.minutes).filter((value) => value !== null);
  const disrupted = active.length > 0;
  const at = `${new Date(updated).toISOString().slice(0, 16).replace("T", " ")} UTC`;
  const summary = disrupted
    ? `Yes. ${active.slice(0, 4).map(tell).join(". ")}.`
    : `No. The FAA lists no ground stop, delay program, delay of 15 minutes or more, or closure at ${stations.map(place).join(" or ")}.`;
  return {
    route_or_flight: stations.join("-"),
    disrupted,
    status: disrupted ? STATUS[active[0].kind] : "on time",
    delay_minutes: disrupted ? (minutes.length > 0 ? Math.max(...minutes) : null) : 0,
    reason: disrupted ? active[0].reason : null,
    events: active.map(({ code, kind, reason, minutes: delay }) => ({ airport: code, kind, reason, delay_minutes: delay })),
    as_of: new Date(updated).toISOString(),
    source: "FAA National Airspace System status",
    answer: `${summary} From the FAA at ${at}. Single flights can still differ.${outside.length > 0 ? ` I can't see ${outside.join(" or ")}.` : ""}`,
  };
}
