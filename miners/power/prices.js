import { badInput, notCovered, notFound, unavailable } from "../../lib/errors.js";
import { fetchBytes, fetchText } from "../../lib/upstream.js";
import { unzip } from "../../lib/zip.js";
import { local } from "./clock.js";
import { europe } from "./europe.js";
import { findPlace, needsAccount } from "./places.js";
import { ercot, isoNe, miso, spp } from "./us.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const iso = (time) => new Date(time).toISOString();
const said = (time) => `${iso(time).slice(0, 16).replace("T", " ")} UTC`;

export function parseHour(text, now) {
  const plain = text.trim().replace(/\s*(?:UTC|GMT)$/i, "Z").replace(/^(\d{4}-\d{2}-\d{2}) (\d{2})/, "$1T$2");
  const parts = plain.match(/^(\d{4}-\d{2}-\d{2})T(\d{2})(?::(\d{2})(?::(\d{2})(?:\.\d+)?)?)?(Z|[+-]\d{2}:?\d{2})?$/i);
  if (!parts) throw badInput("interval_start must be a date and hour, for example 2026-12-28T18:00:00Z.");
  const zone = parts[5] ? parts[5].toUpperCase().replace(/^([+-]\d{2})(\d{2})$/, "$1:$2") : "Z";
  const time = Date.parse(`${parts[1]}T${parts[2]}:${parts[3] ?? "00"}:${parts[4] ?? "00"}${zone}`);
  if (Number.isNaN(time) || new Date(`${parts[1]}T00:00:00Z`).toISOString().slice(0, 10) !== parts[1]) throw badInput("interval_start is not a real date and time.");
  if (time > now + 2 * DAY) throw notCovered("Day-ahead prices are published only for today and tomorrow.");
  return { hour: Math.floor(time / HOUR) * HOUR, assumedUtc: !parts[5] };
}

const NY = "America/New_York";
async function nyiso(zone, hour) {
  const { day, stamp } = local(hour, NY);
  const options = { name: "NYISO", hosts: ["mis.nyiso.com"], maxBytes: 1_500_000 };
  const base = "https://mis.nyiso.com/public/csv/damlbmp/";
  let { status, text } = await fetchText(`${base}${day}damlbmp_zone.csv`, options);
  // Daily files stay up for about ten days. Older ones are in a zip for each month.
  if (status === 404) {
    const month = await fetchBytes(`${base}${day.slice(0, 6)}01damlbmp_zone_csv.zip`, options);
    const file = month.status === 404 ? null : await unzip(month.bytes, (name) => name.startsWith(day)).catch(() => null);
    if (!file) throw notFound(`NYISO has no day-ahead prices for ${stamp.slice(0, 10)} yet, or no longer keeps them.`);
    text = file.text;
  }
  const rows = text.split("\n").filter((line) => line.replaceAll('"', "").startsWith(`${stamp},${zone},`));
  // When clocks go back, one local hour comes twice: summer time first.
  const row = rows.length === 2 ? rows[local(hour, NY).offset === local(hour - HOUR, NY).offset ? 0 : 1] : rows[0];
  if (!row) throw notFound(`NYISO lists no ${zone} price for ${stamp} Eastern.`);
  return { price: Number(row.split(",")[3]), currency: "USD", source: "NYISO" };
}

const CAL = "America/Los_Angeles";
const compact = (time) => `${iso(time).slice(0, 16).replaceAll("-", "")}-0000`;
export async function caisoDay(node, hour, wait = 5500) {
  // Ask for the whole trading day once, since CAISO limits how often it can be called.
  const { offset } = local(hour, CAL);
  const start = Math.floor((hour + offset) / DAY) * DAY - offset;
  const query = new URLSearchParams({ resultformat: "6", queryname: "PRC_LMP", version: "12", market_run_id: "DAM", node });
  const ask = () => fetchBytes(`https://oasis.caiso.com/oasisapi/SingleZip?${query}&startdatetime=${compact(start)}&enddatetime=${compact(start + DAY)}`, { name: "CAISO", hosts: ["oasis.caiso.com"], timeoutMs: 12_000, maxBytes: 300_000 });
  // CAISO takes one call every five seconds, so wait once and ask again.
  const { bytes } = await ask().catch(async (error) => {
    if (!/limiting calls/.test(error.message)) throw error;
    await new Promise((resolve) => setTimeout(resolve, wait));
    return ask();
  });
  const file = await unzip(bytes, () => true).catch(() => null);
  if (!file) throw unavailable("CAISO sent an unreadable answer. Try again shortly.");
  if (file.text.includes("<m:ERR_CODE>")) {
    if (file.text.includes("<m:ERR_CODE>1000<")) throw notFound(`CAISO has no day-ahead price for ${node} on that day. Check the node's name, for example TH_NP15_GEN-APND.`);
    throw unavailable("CAISO refused that request. Try again shortly.");
  }
  const [head, ...lines] = file.text.trim().split(/\r?\n/).map((line) => line.split(","));
  const [from, kind, id, price] = ["INTERVALSTARTTIME_GMT", "LMP_TYPE", "NODE_ID", "MW"].map((name) => head.indexOf(name));
  if ([from, kind, id, price].includes(-1)) throw unavailable("CAISO's answer has changed, so I can't read it safely.");
  return Object.fromEntries(lines.filter((line) => line[kind] === "LMP" && line[id] === node).map((line) => [Date.parse(line[from].replace(/-00:00$/, "Z")), Number(line[price])]));
}

const MARKETS = {
  NYISO: { title: "NYISO", read: nyiso },
  EPEX: { title: "European day-ahead auction", read: europe },
  ERCOT: { title: "ERCOT", read: ercot },
  MISO: { title: "MISO", read: miso },
  "ISO-NE": { title: "ISO New England", read: isoNe },
  SPP: { title: "SPP", read: spp },
};

export async function dayAheadPrice({ node_or_zone, interval_start }, keep = (key, work) => work(), now = Date.now()) {
  const place = findPlace(node_or_zone);
  if (!place) throw notCovered(needsAccount(node_or_zone) ?? "I cover CAISO, ERCOT, MISO, NYISO, ISO New England, SPP and most European bidding zones. Try TH_NP15_GEN-APND, HB_NORTH, N.Y.C. or DE-LU.");
  const { hour, assumedUtc } = parseHour(interval_start, now);
  const found = await keep(`${place.market} ${place.id} ${hour}`, async () => {
    if (place.market !== "CAISO") return MARKETS[place.market].read(place.id, hour);
    const { offset } = local(hour, CAL);
    const day = await keep(`CAISO ${place.id} day ${Math.floor((hour + offset) / DAY)}`, () => caisoDay(place.id, hour));
    if (!Object.hasOwn(day, hour)) throw notFound(`CAISO lists no ${place.id} price for ${said(hour)}.`);
    return { price: day[hour], currency: "USD", source: "CAISO OASIS" };
  });
  if (!Number.isFinite(found.price)) throw unavailable(`${place.market} sent an unreadable price. Try again shortly.`);
  const price = Number(found.price.toFixed(5));
  const market = place.market === "EPEX" ? MARKETS.EPEX.title : `${MARKETS[place.market]?.title ?? "CAISO"} day-ahead`;
  return {
    node_or_zone: place.id, market, interval_start: iso(hour), interval_end: iso(hour + HOUR), lmp_usd_per_mwh: price, currency: found.currency, price_eur_per_mwh: found.euros ?? null, source: found.source,
    answer: `The ${market} price for ${place.id} in the hour from ${said(hour)} is $${price} per MWh${found.euros === undefined ? "" : `, converted from ${found.euros} euros at ${found.rate}`}, from ${found.source}.${assumedUtc ? " I read the time as UTC." : ""}`,
  };
}
