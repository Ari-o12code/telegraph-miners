import { badInput, notCovered, notFound, unavailable } from "../../lib/errors.js";
import { edgeCache, fetchBytes, fetchJson, fetchText, whenFree } from "../../lib/upstream.js";
import { unzip } from "../../lib/zip.js";
import { findPlace } from "./places.js";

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

// The wall clock in a zone, as numbers, and its gap from UTC.
function local(time, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(time)).map(({ type, value }) => [type, value]));
  return { day: `${parts.year}${parts.month}${parts.day}`, stamp: `${parts.month}/${parts.day}/${parts.year} ${parts.hour}:${parts.minute}`, offset: Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - time };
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

async function europe(zone, hour) {
  const query = new URLSearchParams({ bzn: zone, start: iso(hour).slice(0, 16) + "Z", end: iso(hour + HOUR - 60_000).slice(0, 16) + "Z" });
  const [{ status, data }, fx] = await Promise.all([
    whenFree(() => fetchJson(`https://api.energy-charts.info/price?${query}`, { name: "energy-charts", hosts: ["api.energy-charts.info"], maxBytes: 100_000, cf: edgeCache(3600) })),
    fetchJson(`https://api.frankfurter.dev/v1/${iso(Math.min(hour, Date.now())).slice(0, 10)}?base=EUR&symbols=USD`, { name: "Frankfurter", hosts: ["api.frankfurter.dev"], maxBytes: 10_000 }),
  ]);
  const inHour = (data?.unix_seconds ?? []).flatMap((second, i) => (second * 1000 >= hour && second * 1000 < hour + HOUR && typeof data.price?.[i] === "number" ? [data.price[i]] : []));
  if (status === 404 || inHour.length === 0) throw notFound(`There is no day-ahead price for ${zone} at ${said(hour)} yet, or it is not open data.`);
  const rate = fx.data?.rates?.USD;
  if (typeof rate !== "number" || !(rate > 0.5 && rate < 2)) throw unavailable("I can't convert euros to dollars right now. Try again shortly.");
  const euros = inHour.reduce((sum, value) => sum + value, 0) / inHour.length;
  return { price: euros * rate, euros: Number(euros.toFixed(2)), rate, currency: "USD", source: "energy-charts.info (CC BY 4.0)" };
}

export async function dayAheadPrice({ node_or_zone, interval_start }, keep = (key, work) => work(), now = Date.now()) {
  const place = findPlace(node_or_zone);
  if (!place) throw notCovered("I cover CAISO nodes, NYISO zones and European bidding zones. Try TH_NP15_GEN-APND, N.Y.C. or DE-LU.");
  const { hour, assumedUtc } = parseHour(interval_start, now);
  const found = await keep(`${place.market} ${place.id} ${hour}`, async () => {
    if (place.market === "NYISO") return nyiso(place.id, hour);
    if (place.market === "EPEX") return europe(place.id, hour);
    const { offset } = local(hour, CAL);
    const day = await keep(`CAISO ${place.id} day ${Math.floor((hour + offset) / DAY)}`, () => caisoDay(place.id, hour));
    if (!Object.hasOwn(day, hour)) throw notFound(`CAISO lists no ${place.id} price for ${said(hour)}.`);
    return { price: day[hour], currency: "USD", source: "CAISO OASIS" };
  });
  if (!Number.isFinite(found.price)) throw unavailable(`${place.market} sent an unreadable price. Try again shortly.`);
  const price = Number(found.price.toFixed(5));
  const market = { NYISO: "NYISO day-ahead", CAISO: "CAISO day-ahead", EPEX: "European day-ahead auction" }[place.market];
  return {
    node_or_zone: place.id, market, interval_start: iso(hour), interval_end: iso(hour + HOUR), lmp_usd_per_mwh: price, currency: found.currency, price_eur_per_mwh: found.euros ?? null, source: found.source,
    answer: `$${price} per MWh. That is the ${market} price for ${place.id} in the hour from ${said(hour)}${found.euros === undefined ? "" : `, converted from ${found.euros} euros at ${found.rate}`}, from ${found.source}.${assumedUtc ? " I read the time as UTC." : ""}`,
  };
}
