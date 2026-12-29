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

const readers = (zone) => [
  ...(Object.hasOwn(SMARD, zone) ? [["Bundesnetzagentur | SMARD.de (CC BY 4.0)", smard]] : []),
  ...(DANISH.has(zone) ? [["Energi Data Service", danish]] : []),
  ...(/^(?:SE|NO)\d$/.test(zone) ? [[NORDIC[zone.slice(0, 2)][1], nordic]] : []),
  ...(Object.hasOwn(SMARD, zone) ? [["energy-charts.info (CC BY 4.0)", energyCharts]] : []),
];

async function dollarsPerEuro(hour) {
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
