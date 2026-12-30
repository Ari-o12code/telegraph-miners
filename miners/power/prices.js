import { notCovered, notFound, unavailable } from "../../lib/errors.js";
import { edgeCache, fetchBytes, fetchText, whenFree } from "../../lib/upstream.js";
import { unzip } from "../../lib/zip.js";
import { local } from "./clock.js";
import { europe } from "./europe.js";
import { findPlace, needsAccount, placeIn } from "./places.js";
import { spanPrice } from "./spans.js";
import { ercot, isoNe, miso, spp } from "./us.js";
import { readHour } from "./when.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const iso = (time) => new Date(time).toISOString();
const said = (time) => `${iso(time).slice(0, 16).replace("T", " ")} UTC`;

const NY = "America/New_York";
async function nyisoFile(day, hour) {
  const { stamp } = local(hour, NY);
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
  return text;
}
async function nyiso(zone, hour) {
  const { day, stamp } = local(hour, NY);
  const text = await nyisoFile(day, hour);
  const rows = text.split("\n").filter((line) => line.replaceAll('"', "").startsWith(`${stamp},${zone},`));
  // When clocks go back, one local hour comes twice: summer time first.
  const row = rows.length === 2 ? rows[local(hour, NY).offset === local(hour - HOUR, NY).offset ? 0 : 1] : rows[0];
  if (!row) throw notFound(`NYISO lists no ${zone} price for ${stamp} Eastern.`);
  return { price: Number(row.split(",")[3]), currency: "USD", source: "NYISO" };
}

async function nyisoDay(zone, starts) {
  const { day } = local(starts[0], NY);
  const text = await nyisoFile(day, starts[0]);
  const prices = text.split("\n").filter((line) => line.split(",")[1]?.replaceAll('"', "") === zone).map((line) => Number(line.split(",")[3]));
  if (prices.length < starts.length) throw notFound("NYISO has no full day of prices for that date yet.");
  return starts.map((hour, i) => ({ hour, price: prices[i] }));
}

const CAL = "America/Los_Angeles";
const compact = (time) => `${iso(time).slice(0, 16).replaceAll("-", "")}-0000`;
const PAUSES = [5500, 6500, 9000];
export async function caisoDay(node, hour, pauses = PAUSES) {
  // Ask for the whole trading day once, since CAISO limits how often it can be called.
  const { offset } = local(hour, CAL);
  const start = Math.floor((hour + offset) / DAY) * DAY - offset;
  const query = new URLSearchParams({ resultformat: "6", queryname: "PRC_LMP", version: "12", market_run_id: "DAM", node });
  const ask = () => fetchBytes(`https://oasis.caiso.com/oasisapi/SingleZip?${query}&startdatetime=${compact(start)}&enddatetime=${compact(start + DAY)}`, { name: "CAISO", hosts: ["oasis.caiso.com"], timeoutMs: 12_000, maxBytes: 300_000, ...(start + DAY < Date.now() ? { cf: edgeCache(86_400) } : {}) });
  // CAISO takes one call every five seconds, so wait and ask again.
  const { bytes } = await whenFree(ask, pauses);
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

// A yes or no when the question sets a limit on the price.
function verdict(question, price) {
  const [, word, limit] = question?.match(/\b(above|over|exceed(?:s|ed)?|more than|higher than|greater than|at least|below|under|less than|lower than|cheaper than|at most)\s+(?:US)?\$?\s?(-?\d+(?:\.\d+)?)/i) ?? [];
  if (!word) return "";
  const [bound, up] = [Number(limit), !/below|under|less|lower|cheaper|at most/i.test(word)];
  return (up ? price > bound : price < bound) || (/^at /i.test(word) && price === bound) ? "Yes. " : "No. ";
}

export async function dayAheadPrice({ node_or_zone = "", interval_start, question }, keep = (key, work) => work(), now = Date.now()) {
  const place = findPlace(node_or_zone) ?? placeIn(node_or_zone) ?? (needsAccount(node_or_zone) ? null : placeIn(question ?? ""));
  if (!place) throw notCovered(needsAccount(`${node_or_zone} ${question ?? ""}`) ?? "I cover CAISO, ERCOT, MISO, NYISO, ISO New England, SPP and 22 European bidding zones. Try TH_NP15_GEN-APND, HB_NORTH, N.Y.C. or DE-LU.");
  const span = await spanPrice({ node_or_zone, interval_start, question }, place, { nyisoDay, caisoDay }, keep, now);
  if (span) return span;
  const { hour, zone, assumedUtc } = readHour(interval_start, question, place.market, now);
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
    answer: `${verdict(question, price)}The ${market} price for ${place.id} in the hour from ${said(hour)}${zone && zone !== "UTC" ? ` (${local(hour, zone).stamp} in ${zone})` : ""} is $${price} per MWh${found.euros === undefined ? "" : `, converted from ${found.euros} euros at ${found.rate}`}, from ${found.source}.${assumedUtc ? " I read the time as UTC." : ""}${/\breal[- ]?time\b|\bRTM?\b/.test(question ?? "") ? " That is the day-ahead price, not the real-time one." : ""}`,
  };
}
