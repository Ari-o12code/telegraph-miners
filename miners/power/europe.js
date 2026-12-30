import { PublicError, notFound, unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson } from "../../lib/upstream.js";
import { local } from "./clock.js";

const HOUR = 3_600_000;
const mean = (values) => (values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
const within = (time, hour) => time >= hour && time < hour + HOUR;

// The German regulator's series numbers for its own and its neighbours' prices.
const SMARD = { "DE-LU": 4169, BE: 4996, NO2: 4997, AT: 4170, DK1: 252, DK2: 253, FR: 254, "IT-North": 255, NL: 256, PL: 257, SE4: 258, CH: 259, SI: 260, CZ: 261, HU: 262 };
async function smard(zone, hour) {
  const get = (path) => fetchJson(`https://www.smard.de/app/chart_data/${SMARD[zone]}/DE/${path}.json`, { name: "SMARD", hosts: ["www.smard.de"], maxBytes: 200_000, cf: edgeCache(900) });
  const { data: weeks } = await get("index_hour");
  const week = weeks?.timestamps?.filter((time) => time <= hour).at(-1);
  if (!week) return null;
  const { data } = await get(`${SMARD[zone]}_DE_hour_${week}`);
  const found = data?.series?.find(([time]) => time === hour)?.[1];
  return typeof found === "number" ? found : null;
}

const DANISH = new Set(["DK1", "DK2", "SE3", "SE4", "NO2", "DE-LU"]);
async function danish(zone, hour) {
  const stamp = (time) => new Date(time).toISOString().slice(0, 16);
  const query = new URLSearchParams({ start: stamp(hour), end: stamp(hour + HOUR), timezone: "UTC", filter: JSON.stringify({ PriceArea: [zone === "DE-LU" ? "DE" : zone] }), limit: "10" });
  const { data } = await fetchJson(`https://api.energidataservice.dk/dataset/DayAheadPrices?${query}`, { name: "Energi Data Service", hosts: ["api.energidataservice.dk"], maxBytes: 50_000 });
  return mean((data?.records ?? []).filter(({ TimeUTC }) => within(Date.parse(`${TimeUTC}Z`), hour)).map(({ DayAheadPriceEUR }) => DayAheadPriceEUR));
}

const NORDIC = { SE: ["www.elprisetjustnu.se", "Elpriset just nu"], NO: ["www.hvakosterstrommen.no", "Hva koster strømmen"] };
async function nordic(zone, hour) {
  const [host, name] = NORDIC[zone.slice(0, 2)];
  const { day } = local(hour, "Europe/Oslo");
  const { status, data } = await fetchJson(`https://${host}/api/v1/prices/${day.slice(0, 4)}/${day.slice(4, 6)}-${day.slice(6)}_${zone}.json`, { name, hosts: [host], maxBytes: 100_000 });
  if (status === 404 || !Array.isArray(data)) return null;
  const price = mean(data.filter(({ time_start }) => within(Date.parse(time_start), hour)).map(({ EUR_per_kWh }) => EUR_per_kWh));
  return price === null ? null : price * 1000;
}

async function energyCharts(zone, hour) {
  const query = new URLSearchParams({ bzn: zone, start: `${new Date(hour).toISOString().slice(0, 16)}Z`, end: `${new Date(hour + HOUR - 60_000).toISOString().slice(0, 16)}Z` });
  const { data } = await fetchJson(`https://api.energy-charts.info/price?${query}`, { name: "energy-charts", hosts: ["api.energy-charts.info"], maxBytes: 100_000, cf: edgeCache(3600) });
  return mean((data?.unix_seconds ?? []).flatMap((second, i) => (within(second * 1000, hour) && typeof data.price?.[i] === "number" ? [data.price[i]] : [])));
}

// Every hour from one time to another, for a whole day at once.
export async function europeSpan(zone, from, to) {
  const tries = [
    ...(Object.hasOwn(SMARD, zone) ? [["Bundesnetzagentur | SMARD.de (CC BY 4.0)", async () => {
      const get = (path) => fetchJson(`https://www.smard.de/app/chart_data/${SMARD[zone]}/DE/${path}.json`, { name: "SMARD", hosts: ["www.smard.de"], maxBytes: 200_000, cf: edgeCache(900) });
      const { data: weeks } = await get("index_hour");
      const wanted = (weeks?.timestamps ?? []).filter((time, i, all) => time < to && (all[i + 1] ?? Infinity) > from).slice(0, 6);
      const series = (await Promise.all(wanted.map((week) => get(`${SMARD[zone]}_DE_hour_${week}`)))).flatMap(({ data }) => data?.series ?? []);
      return series.filter(([time, price]) => time >= from && time < to && typeof price === "number").map(([time, price]) => ({ hour: time, euros: price }));
    }]] : []),
    ...(DANISH.has(zone) ? [["Energi Data Service", async () => byHour(await danishRows(zone, from, to))]] : []),
    ...(/^(?:SE|NO)\d$/.test(zone) ? [[NORDIC[zone.slice(0, 2)][1], async () => {
      const found = [];
      for (let hour = from; hour < to; hour += 24 * HOUR) found.push(...await nordicRows(zone, hour + 12 * HOUR));
      return byHour(found).filter(({ hour }) => hour >= from && hour < to);
    }]] : []),
    ...(Object.hasOwn(SMARD, zone) ? [["energy-charts.info (CC BY 4.0)", async () => byHour(await chartRows(zone, from, to))]] : []),
  ];
  let down = null;
  for (const [source, read] of tries) {
    try { const rows = await read(); if (rows.length >= Math.min(20, (to - from) / HOUR)) return { rows, source }; } catch (error) { if (!(error instanceof PublicError)) throw error; down = error; }
  }
  if (down) throw down;
  throw notFound(`There are no day-ahead prices for ${zone} in that time yet.`);
}
const byHour = (rows) => {
  const hours = {};
  for (const { time, euros } of rows) (hours[Math.floor(time / HOUR) * HOUR] ??= []).push(euros);
  return Object.entries(hours).map(([hour, list]) => ({ hour: Number(hour), euros: mean(list) })).sort((a, b) => a.hour - b.hour);
};
const stamped = (time) => new Date(time).toISOString().slice(0, 16);
async function danishRows(zone, from, to) {
  const query = new URLSearchParams({ start: stamped(from), end: stamped(to), timezone: "UTC", filter: JSON.stringify({ PriceArea: [zone === "DE-LU" ? "DE" : zone] }), limit: "1000" });
  const { data } = await fetchJson(`https://api.energidataservice.dk/dataset/DayAheadPrices?${query}`, { name: "Energi Data Service", hosts: ["api.energidataservice.dk"], maxBytes: 300_000 });
  return (data?.records ?? []).map(({ TimeUTC, DayAheadPriceEUR }) => ({ time: Date.parse(`${TimeUTC}Z`), euros: DayAheadPriceEUR }));
}
async function nordicRows(zone, hour) {
  const [host, name] = NORDIC[zone.slice(0, 2)];
  const { day } = local(hour, "Europe/Oslo");
  const { status, data } = await fetchJson(`https://${host}/api/v1/prices/${day.slice(0, 4)}/${day.slice(4, 6)}-${day.slice(6)}_${zone}.json`, { name, hosts: [host], maxBytes: 100_000 });
  return status === 404 || !Array.isArray(data) ? [] : data.map(({ time_start: time, EUR_per_kWh: price }) => ({ time: Date.parse(time), euros: price * 1000 }));
}
async function chartRows(zone, from, to) {
  const query = new URLSearchParams({ bzn: zone, start: `${stamped(from)}Z`, end: `${stamped(to - 60_000)}Z` });
  const { data } = await fetchJson(`https://api.energy-charts.info/price?${query}`, { name: "energy-charts", hosts: ["api.energy-charts.info"], maxBytes: 300_000, cf: edgeCache(3600) });
  return (data?.unix_seconds ?? []).flatMap((second, i) => (typeof data.price?.[i] === "number" ? [{ time: second * 1000, euros: data.price[i] }] : []));
}
// One quarter of an hour, where the auction trades them.
export async function europeQuarter(zone, time) {
  const tries = [...(DANISH.has(zone) ? [["Energi Data Service", danishRows]] : []), ...(/^(?:SE|NO)\d$/.test(zone) ? [[NORDIC[zone.slice(0, 2)][1], (one, from) => nordicRows(one, from)]] : []), ["energy-charts.info (CC BY 4.0)", chartRows]];
  let down = null;
  for (const [source, read] of tries) {
    try {
      const start = Math.floor(time / HOUR) * HOUR;
      const rows = (await read(zone, start, start + HOUR)).filter((row) => row.time >= start && row.time < start + HOUR);
      const row = rows.find((one) => one.time === time);
      if (row && rows.length >= 4) return { euros: row.euros, hour: mean(rows.map(({ euros }) => euros)), source };
      if (rows.length === 1) return { euros: rows[0].euros, hour: rows[0].euros, source, hourly: true };
    } catch (error) { if (!(error instanceof PublicError)) throw error; down = error; }
  }
  if (down) throw down;
  throw notFound(`There is no day-ahead price for ${zone} in that quarter hour yet.`);
}

const readers = (zone) => [
  ...(Object.hasOwn(SMARD, zone) ? [["Bundesnetzagentur | SMARD.de (CC BY 4.0)", smard]] : []),
  ...(DANISH.has(zone) ? [["Energi Data Service", danish]] : []),
  ...(/^(?:SE|NO)\d$/.test(zone) ? [[NORDIC[zone.slice(0, 2)][1], nordic]] : []),
  ...(Object.hasOwn(SMARD, zone) ? [["energy-charts.info (CC BY 4.0)", energyCharts]] : []),
];

export async function dollarsPerEuro(hour) {
  const day = new Date(Math.min(hour, Date.now())).toISOString().slice(0, 10);
  const { data } = await fetchJson(`https://api.frankfurter.dev/v1/${day}?base=EUR&symbols=USD`, { name: "Frankfurter", hosts: ["api.frankfurter.dev"], maxBytes: 10_000 });
  const rate = data?.rates?.USD;
  if (typeof rate !== "number" || !(rate > 0.5 && rate < 2)) throw unavailable("I can't convert euros to dollars right now. Try again shortly.");
  return rate;
}

// Ask each source in turn. A price is missing only when one says so and none has it.
export async function europe(zone, hour) {
  const fx = dollarsPerEuro(hour);
  fx.catch(() => {});
  let down = null;
  let answered = false;
  for (const [source, read] of readers(zone)) {
    try {
      const euros = await read(zone, hour);
      if (euros !== null) return { price: euros * (await fx), euros: Number(euros.toFixed(2)), rate: await fx, currency: "USD", source };
      answered = true;
    } catch (error) {
      if (!(error instanceof PublicError)) throw error;
      down = error;
    }
  }
  if (!answered) throw down;
  throw notFound(`There is no day-ahead price for ${zone} in that hour yet.`);
}
