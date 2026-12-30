import { badInput, notCovered, notFound } from "../../lib/errors.js";
import { addDays, longDate, weekday } from "../../lib/dates.js";
import { local } from "./clock.js";
import { dollarsPerEuro, europeQuarter, europeSpan } from "./europe.js";
import { placesIn } from "./places.js";
import { ercotDay, isoNeDay, misoDay, sppDay } from "./us.js";
import { HOME, ISO, at, dayIn, readHour, zoneIn } from "./when.js";

const HOUR = 3_600_000;
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const money = (value, places = 2) => `${value < 0 ? "-" : ""}$${Math.abs(value).toFixed(places)}`;
const pad = (number) => String(number).padStart(2, "0");
const NAMES = { NYISO: "NYISO", EPEX: "European", ERCOT: "ERCOT", MISO: "MISO", "ISO-NE": "ISO New England", SPP: "SPP", CAISO: "CAISO" };

const PEAK = /\bon-?\s?peak\b|\bpeak(?:load| load| hours?| average| block| period| product)\b|\b(?:7|5)x16\b/i;
const OFF = /\boff-?\s?peak\b/i;
const WHOLE = /\b(?:average|mean|averaged|baseload|base load|daily|whole day|all (?:24 )?hours|24[- ]hour|across the day)\b/i;
const EDGE = /\b(?:highest|lowest|maximum|minimum|max|min|most expensive|cheapest|peaked|spread between|range|negative)\b/i;
const QUARTER = /\b(?:15|fifteen)[- ]?min(?:ute)?s?\b|\bquarter[- ]?hour(?:ly)?\b|\b\d{1,2}:(?:15|45)\b|\bMTU\b/i;
const PAIR = /\b(?:compar\w*|versus|vs\.?|difference|spread|higher|lower|cheaper|dearer|more expensive|than|between|both|basis|premium|discount)\b/i;

// The hours of a trading day that count as peak, by each market's own convention, as [first, last + 1].
const PEAKS = { NYISO: [7, 23], "ISO-NE": [7, 23], MISO: [7, 23], ERCOT: [6, 22], SPP: [6, 22], CAISO: [6, 22], EPEX: [8, 20] };
function peakHours(text, market) {
  const ending = text.match(/\bHE\s?0?(\d{1,2})\s*(?:-|–|to|through|thru)\s*(?:HE\s?)?0?(\d{1,2})\b/i) ?? text.match(/\bhours? ending\s*0?(\d{1,2})\s*(?:-|–|to|through|thru)\s*0?(\d{1,2})\b/i);
  if (ending) return [Number(ending[1]) - 1, Number(ending[2])];
  const clock = text.match(/\b(\d{1,2})(?::00)?\s*(am|pm)?\s*(?:-|–|to|through|until)\s*(\d{1,2})(?::00)?\s*(am|pm)?\b(?!\s*(?:\d|%|-))/i);
  if (clock && (clock[2] || clock[4] || /:00/.test(clock[0]))) {
    const of = (hour, half) => (half ? (Number(hour) % 12) + (/pm/i.test(half) ? 12 : 0) : Number(hour));
    const [first, last] = [of(clock[1], clock[2] ?? (Number(clock[1]) < 12 && clock[4] && !clock[2] ? "am" : undefined)), of(clock[3], clock[4])];
    if (first < last && last <= 24) return [first, last];
  }
  return PEAKS[market];
}

export function wants(text, places) {
  if (QUARTER.test(text) && places.some(({ market }) => market === "EPEX")) return "quarter";
  if (OFF.test(text) && !PEAK.test(text.replace(OFF, " "))) return "off";
  if (PEAK.test(text) && !/\bpeak price\b/i.test(text)) return "peak";
  if (EDGE.test(text) && !(places.length > 1 && !/\b(?:hour|when|time)\b/i.test(text) && !/\bhighest|lowest\b/i.test(text))) return "edge";
  if (WHOLE.test(text)) return "day";
  return places.length > 1 && PAIR.test(text) ? "hour" : null;
}

// The day in question, on the market's own calendar.
function dayFor(given, question, market, now) {
  const field = (given ?? "").match(ISO);
  if (field) return field[1];
  const said = (question ?? "").match(ISO);
  if (said) return said[1];
  return dayIn(readHour(given, question, market, now).hour, HOME[market]);
}
const startsOf = (day, zone) => { const starts = []; for (let hour = at(day, 0, zone); hour < at(addDays(day, 1), 0, zone); hour += HOUR) starts.push(hour); return starts; };

async function dayOf(place, day, readers, keep) {
  const zone = HOME[place.market];
  const starts = startsOf(day, zone);
  return keep(`${place.market} ${place.id} whole ${day}`, async () => {
    if (place.market === "EPEX") {
      const [{ rows, source }, rate] = await Promise.all([europeSpan(place.id, starts[0], starts.at(-1) + HOUR), dollarsPerEuro(starts[0])]);
      return { rows: rows.map(({ hour, euros }) => ({ hour, euros, price: euros * rate })), source, rate };
    }
    const read = { ERCOT: ercotDay, MISO: misoDay, "ISO-NE": isoNeDay, SPP: sppDay, NYISO: readers.nyisoDay, CAISO: async (id) => { const all = await readers.caisoDay(id, starts[12]); return starts.filter((hour) => Object.hasOwn(all, hour)).map((hour) => ({ hour, price: all[hour] })); } }[place.market];
    const rows = await read(place.id, starts);
    if (!rows.length) throw notFound(`${NAMES[place.market]} has no day-ahead prices for ${longDate(day)} yet.`);
    return { rows, source: place.market === "CAISO" ? "CAISO OASIS" : NAMES[place.market] };
  });
}

const spanOf = ([first, last]) => `${pad(first)}:00 to ${pad(last)}:00 local time (hours ending ${first + 1} to ${last})`;
const inEuros = (rows) => (rows[0]?.euros === undefined ? null : mean(rows.map(({ euros }) => euros)));
const euro = (value) => `${value.toFixed(2)} euros`;

// Averages, peaks, extremes, quarter hours and comparisons, for one day.
export async function spanPrice({ node_or_zone: given = "", interval_start: when = "", question = "" }, first, readers, keep, now) {
  const text = [question, given, when].filter((part, i, all) => part && !all.slice(0, i).some((before) => before.includes(part))).join("\n");
  const named = placesIn(text);
  const places = PAIR.test(text) && named.length > 1 ? named.slice(0, 4) : [first];
  const kind = wants(text, places);
  if (!kind) return null;
  if (kind === "quarter") return quarter(places.find(({ market }) => market === "EPEX"), when, question, text, now);
  if (kind === "hour") return hourly(places, when, question, readers, keep, now);
  const day = dayFor(when, question, places[0].market, now);
  if (day > addDays(dayIn(now, "UTC"), 2)) throw notCovered("Day-ahead prices are published only for today and tomorrow.");
  const read = await Promise.all(places.map(async (place) => ({ place, ...(await dayOf(place, day, readers, keep)) })));
  const rows = read.map(({ place, rows: all, source, rate }) => {
    const window = peakHours(text, place.market);
    const clock = ({ hour }) => local(hour, HOME[place.market]).clock;
    const used = kind === "peak" ? all.filter((row) => clock(row) >= window[0] && clock(row) < window[1]) : kind === "off" ? all.filter((row) => clock(row) < window[0] || clock(row) >= window[1]) : all;
    const [top, low] = [used.reduce((a, b) => (b.price > a.price ? b : a)), used.reduce((a, b) => (b.price < a.price ? b : a))];
    return { place, window, source, rate, used, top, low, average: mean(used.map(({ price }) => price)), euros: inEuros(used), clock };
  });
  const label = { peak: "on-peak average", off: "off-peak average", day: "average", edge: "average" }[kind];
  const hourAt = (row, one) => `${pad(row.clock(one))}:00`;
  const say = (row) => `${row.place.id} ${money(row.average)} per MWh${row.euros === null ? "" : ` (${euro(row.euros)})`}`;
  const main = rows[0];
  const weekend = [0, 6].includes(weekday(day));
  const rule = kind === "peak" || kind === "off" ? ` On-peak here is ${spanOf(main.window)}.${weekend && !/\bEPEX\b/.test(main.place.market) ? " That date is a weekend, when US markets count every hour as off-peak, so check your contract's convention." : ""}` : "";
  const edges = (row) => `${kind === "edge" ? "The highest hour" : "It ranged from"} ${kind === "edge" ? `for ${row.place.id} was ${hourAt(row, row.top)} at ${money(row.top.price)} and the lowest was ${hourAt(row, row.low)} at ${money(row.low.price)}, local time, a spread of ${money(row.top.price - row.low.price)}` : `${money(row.low.price)} at ${hourAt(row, row.low)} to ${money(row.top.price)} at ${hourAt(row, row.top)}, local time`}.`;
  const base = { node_or_zone: main.place.id, market: `${NAMES[main.place.market]} day-ahead`, interval_start: new Date(main.used[0].hour).toISOString(), interval_end: new Date(main.used.at(-1).hour + HOUR).toISOString(), lmp_usd_per_mwh: Number((kind === "edge" ? (/\b(?:lowest|minimum|min|cheapest)\b/i.test(text) ? main.low : main.top).price : main.average).toFixed(4)), currency: "USD", price_eur_per_mwh: main.euros === null ? null : Number(main.euros.toFixed(2)), source: [...new Set(rows.map(({ source }) => source))].join(", ") };
  const rate = rows.find((row) => row.rate)?.rate;
  const tail = `${rate ? ` Euros are converted at ${rate}, the European Central Bank's rate for that day.` : ""} From ${base.source}, over ${main.used.length} hours.`;
  if (rows.length > 1) {
    const order = [...rows].sort((a, b) => b.average - a.average);
    const [high, low] = [order[0], order.at(-1)];
    const gap = high.average - low.average;
    return { ...base, compared: order.map((row) => ({ node_or_zone: row.place.id, average_usd_per_mwh: Number(row.average.toFixed(2)) })), answer: `${opening(text, rows, high)}${high.place.id} had the higher day-ahead ${label} on ${longDate(day)}, by ${money(gap)} per MWh${low.average > 0 ? ` or ${((gap / low.average) * 100).toFixed(1)}%` : ""}: ${order.map(say).join(", against ")}.${rule}${tail}` };
  }
  return { ...base, answer: `${kind === "edge" ? edges(main) : `The ${base.market} ${label} for ${main.place.id} on ${longDate(day)} was ${money(main.average)} per MWh${main.euros === null ? "" : `, or ${euro(main.euros)}`}. ${edges(main)}`}${kind === "edge" ? ` The day's average on ${longDate(day)} was ${money(main.average)} per MWh.` : ""}${rule}${/\bnegative\b/i.test(text) ? ` ${main.used.filter(({ price }) => price < 0).length} of the ${main.used.length} hours were below zero.` : ""}${tail}` };
}

function opening(text, rows, high) {
  const asked = text.match(/[^.!?\n]*\?/g)?.at(-1) ?? "";
  if (!/^\W*(?:is|was|did|does|were|are)\b/i.test(asked)) return "";
  const up = /\b(?:higher|more expensive|dearer|above|more)\b/i.test(asked);
  const down = /\b(?:lower|cheaper|below|less)\b/i.test(asked);
  if (up === down) return "";
  return (rows[0] === high) === up ? "Yes. " : "No. ";
}

async function hourly(places, when, question, readers, keep, now) {
  const { hour, zone } = readHour(when, question, places[0].market, now);
  const rows = await Promise.all(places.map(async (place) => {
    const day = dayIn(hour, HOME[place.market]);
    const { rows: all, source, rate } = await dayOf(place, day, readers, keep);
    const row = all.find((one) => one.hour === hour);
    if (!row) throw notFound(`${place.id} has no day-ahead price for that hour yet.`);
    return { place, ...row, source, rate };
  }));
  const order = [...rows].sort((a, b) => b.price - a.price);
  const [high, low] = [order[0], order.at(-1)];
  const gap = high.price - low.price;
  const rate = rows.find((row) => row.rate)?.rate;
  return {
    node_or_zone: rows[0].place.id, market: `${NAMES[rows[0].place.market]} day-ahead`, interval_start: new Date(hour).toISOString(), interval_end: new Date(hour + HOUR).toISOString(), lmp_usd_per_mwh: Number(rows[0].price.toFixed(4)), currency: "USD", price_eur_per_mwh: rows[0].euros ?? null, source: [...new Set(rows.map(({ source }) => source))].join(", "), compared: order.map((row) => ({ node_or_zone: row.place.id, usd_per_mwh: Number(row.price.toFixed(2)) })),
    answer: `${opening(question, rows, high)}${high.place.id} was higher by ${money(gap)} per MWh in the hour from ${new Date(hour).toISOString().slice(0, 16).replace("T", " ")} UTC${zone && zone !== "UTC" ? ` (${local(hour, zone).stamp} in ${zone})` : ""}: ${order.map((row) => `${row.place.id} ${money(row.price)}${row.euros === undefined ? "" : ` (${euro(row.euros)})`}`).join(", against ")}. These are day-ahead prices.${rate ? ` Euros are converted at ${rate}.` : ""}`,
  };
}

async function quarter(place, when, question, text, now) {
  const field = when.match(ISO) ?? question.match(ISO);
  const minutes = Number(field?.[3] ?? text.match(/\b\d{1,2}:(\d\d)\b/)?.[1] ?? 0);
  const { hour, zone } = readHour(when, question, "EPEX", now);
  const time = hour + Math.floor(minutes / 15) * 15 * 60_000;
  if (Number.isNaN(time)) throw badInput("Give the quarter hour as a date and time, such as 2026-12-28 18:15 CET.");
  const [{ euros, hour: average, source, hourly: whole }, rate] = await Promise.all([europeQuarter(place.id, time), dollarsPerEuro(time)]);
  const price = euros * rate;
  const utc = new Date(time).toISOString().slice(0, 16).replace("T", " ");
  return {
    node_or_zone: place.id, market: "European day-ahead auction", interval_start: new Date(time).toISOString(), interval_end: new Date(time + (whole ? HOUR : 15 * 60_000)).toISOString(), lmp_usd_per_mwh: Number(price.toFixed(4)), currency: "USD", price_eur_per_mwh: Number(euros.toFixed(2)), source,
    answer: `The European day-ahead price for ${place.id} in the ${whole ? "hour" : "15 minutes"} from ${utc} UTC (${local(time, zoneIn(text) && zoneIn(text) !== "UTC" ? zoneIn(text) : zone && zone !== "UTC" ? zone : "Europe/Berlin").stamp} local time) was ${euro(euros)} per MWh, or ${money(price)} at the European Central Bank's rate of ${rate} for that day.${whole ? " Only the hourly price is published for it." : ` The four quarters of that hour average ${euro(average)}.`} From ${source}.`,
  };
}
