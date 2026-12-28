import { fetchJson } from "../../lib/upstream.js";
import { unavailable } from "../../lib/errors.js";

const HOST = "api.adsbdb.com";
const SECOND = "vrs-standing-data.adsb.lol";
const AIRLINES = {
  delta: "DL", united: "UA", american: "AA", southwest: "WN", jetblue: "B6", alaska: "AS", spirit: "NK", frontier: "F9", hawaiian: "HA", allegiant: "G4", "british airways": "BA", lufthansa: "LH", "air france": "AF", klm: "KL", emirates: "EK",
  "virgin atlantic": "VS", "air canada": "AC", qantas: "QF", "qatar airways": "QR", etihad: "EY", "turkish airlines": "TK", iberia: "IB", "aer lingus": "EI", "japan airlines": "JL", ana: "NH", "singapore airlines": "SQ", "cathay pacific": "CX", "korean air": "KE", ethiopian: "ET",
};
// The route source knows short flight numbers only by the airline's three-letter code.
const LONG = {
  DL: "DAL", UA: "UAL", AA: "AAL", WN: "SWA", B6: "JBU", AS: "ASA", NK: "NKS", F9: "FFT", HA: "HAL", G4: "AAY", BA: "BAW", LH: "DLH", AF: "AFR", KL: "KLM", EK: "UAE", VS: "VIR", AC: "ACA", QF: "QFA", QR: "QTR", EY: "ETD", TK: "THY", IB: "IBE", EI: "EIN",
  JL: "JAL", NH: "ANA", SQ: "SIA", CX: "CPA", KE: "KAL", ET: "ETH",
};
const NAMED = new RegExp(`\\b(${Object.keys(AIRLINES).join("|")})(?: air ?lines| airways| air)?(?: flight)? #?(\\d{1,4})\\b`, "i");
const CODE = /(?<![A-Z0-9])([A-Z]{2}|[A-Z]\d|\d[A-Z]|[A-Z]{3})\s?(\d{1,4})(?![A-Z0-9])/;

const NOT_AIRLINES = /^(?:CAT|RWY|IN|AT|ON|OF|TO|BY|THE|AND|FOR|MAX|JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)$/;

// The flight number in the text, and the text without it.
export function findFlight(text) {
  const named = text.match(NAMED);
  if (named) return { flight: `${AIRLINES[named[1].toLowerCase()]}${Number(named[2])}`, rest: text.replace(named[0], " ") };
  const code = text.toUpperCase().match(CODE);
  if (!code || NOT_AIRLINES.test(code[1])) return { flight: null, rest: text };
  return { flight: `${code[1]}${Number(code[2])}`, rest: `${text.slice(0, code.index)} ${text.slice(code.index + code[0].length)}` };
}

const codes = (list) => list.filter((code) => /^[A-Z]{3}$/.test(code ?? ""));

async function fromFirst(callsign) {
  const { data } = await fetchJson(`https://${HOST}/v0/callsign/${callsign}`, { name: "adsbdb", hosts: [HOST], missing: [400, 404], timeoutMs: 4000, maxBytes: 20_000 });
  const route = data?.response?.flightroute;
  return data && codes([route?.origin, route?.midpoint, route?.destination].map((at) => at?.iata_code));
}

async function fromSecond(callsign) {
  const { data } = await fetchJson(`https://${SECOND}/routes/${callsign.slice(0, 2)}/${callsign}.json`, { name: "The flight route list", hosts: [SECOND], timeoutMs: 6000, maxBytes: 20_000 });
  return data && codes(data.callsign === callsign ? String(data._airport_codes_iata).split("-") : []);
}

// The airports a flight number usually links, or null when nobody lists it.
export async function routeOf(flight) {
  const [, airline, number] = flight.match(/^(\D\D\D|..)(\d+)$/);
  const callsign = `${LONG[airline] ?? airline}${number}`;
  let down = null;
  for (const ask of [fromFirst, fromSecond]) {
    try {
      const stops = await ask(callsign);
      if (stops?.length >= 2) return stops;
      if (stops) down = unavailable("The flight route source sent an unreadable answer. Try again shortly.");
    } catch (error) {
      down = error;
    }
  }
  if (down) throw down;
  return null;
}
