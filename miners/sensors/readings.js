import { badInput, notCovered, notFound, unavailable } from "../../lib/errors.js";
import { fetchJson, fetchText, whenFree } from "../../lib/upstream.js";

// What people call each quantity, then its name in each network. Longest match wins.
const METRICS = [
  { name: "discharge", words: ["discharge", "streamflow", "stream flow", "river flow", "flow rate", "flow"], usgs: "00060" },
  { name: "gage height", words: ["gage height", "gauge height", "stage", "river level", "water level", "level", "height"], usgs: "00065", tides: "water_level" },
  { name: "water temperature", words: ["water temperature", "water temp", "sea surface temperature", "sea temperature", "sst", "wtmp"], usgs: "00010", tides: "water_temperature", buoy: "WTMP" },
  { name: "air temperature", words: ["air temperature", "air temp", "atmp"], usgs: "00020", tides: "air_temperature", buoy: "ATMP" },
  { name: "air pressure", words: ["air pressure", "barometric pressure", "atmospheric pressure", "sea level pressure", "pressure", "pres"], tides: "air_pressure", buoy: "PRES" },
  { name: "wind gust", words: ["wind gust", "gust speed", "gusts", "gust"], tides: "wind.g", buoy: "GST" },
  { name: "wind direction", words: ["wind direction", "wind dir"], tides: "wind.d", buoy: "WDIR" },
  { name: "wind speed", words: ["wind speed", "wind", "wspd"], tides: "wind.s", buoy: "WSPD" },
  { name: "wave height", words: ["significant wave height", "wave height", "waves", "swell height", "wvht"], buoy: "WVHT" },
  { name: "wave period", words: ["dominant wave period", "wave period", "dominant period", "dpd"], buoy: "DPD" },
  { name: "dew point", words: ["dew point", "dewpoint", "dewp"], buoy: "DEWP" },
  { name: "conductance", words: ["specific conductance", "conductivity", "conductance"], usgs: "00095" },
  { name: "dissolved oxygen", words: ["dissolved oxygen", "oxygen"], usgs: "00300" },
  { name: "pH", words: ["ph"], usgs: "00400" },
  { name: "turbidity", words: ["turbidity"], usgs: "63680" },
];
const PHRASES = METRICS.flatMap((metric) => metric.words.map((word) => [word, metric])).sort((a, b) => b[0].length - a[0].length);

export function parseMetric(text) {
  const plain = ` ${text.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim()} `;
  const found = PHRASES.find(([word]) => plain.includes(` ${word} `))?.[1];
  if (found) return found;
  if (/^ ?\d{5} ?$/.test(plain)) return { name: `parameter ${plain.trim()}`, usgs: plain.trim() };
  if (plain.includes("temp")) return METRICS[2];
  throw notCovered(`I read ${METRICS.map(({ name }) => name).join(", ")}, not ${text.slice(0, 40)}.`);
}

export function parseSensor(text) {
  const usgs = text.match(/(?<!\d)(\d{8}|\d{15})(?!\d)/)?.[1];
  if (usgs) return { network: "usgs", id: usgs };
  const tides = text.match(/(?<!\d)(\d{7})(?!\d)/)?.[1];
  if (tides) return { network: "tides", id: tides };
  const buoy = text.match(/(?<![\w])(\d{5}|[A-Za-z]{4}\d)(?![\w])/)?.[1];
  if (buoy) return { network: "buoy", id: buoy.toUpperCase() };
  throw badInput("Send a station number: 8 digits for a USGS gauge, 7 for a NOAA tide station or 5 characters for an NDBC buoy, for example 46042.");
}

const TITLES = { usgs: "USGS gauge", tides: "NOAA tide station", buoy: "NDBC buoy" };
const MAX_AGE_MS = 48 * 3_600_000;
const missing = (network, id, metric) => notFound(`${TITLES[network]} ${id} has no current ${metric.name} reading. Check the station number and what it measures.`);

const USGS_UNITS = { "ft^3/s": "ft3/s", degC: "deg C", "uS/cm @25C": "uS/cm" };
async function usgsLatest(id, code) {
  const query = new URLSearchParams({ f: "json", monitoring_location_id: `USGS-${id}`, parameter_code: code });
  const { data } = await fetchJson(`https://api.waterdata.usgs.gov/ogcapi/v0/collections/latest-continuous/items?${query}`, { name: "USGS", hosts: ["api.waterdata.usgs.gov"], timeoutMs: 6000, maxBytes: 100_000 });
  if (!Array.isArray(data?.features)) throw unavailable("USGS sent an unreadable answer. Try again shortly.");
  const last = data.features.map(({ properties }) => properties).filter(({ value }) => value !== null && value !== "").sort((a, b) => Date.parse(b.time) - Date.parse(a.time))[0];
  return last ? { value: last.value, unit: last.unit_of_measure, time: Date.parse(last.time), place: null, provisional: last.approval_status === "Provisional" } : null;
}

// The older service, slower but with the site's name.
async function usgsOlder(id, code) {
  const query = new URLSearchParams({ format: "json", sites: id, parameterCd: code });
  const { data } = await fetchJson(`https://waterservices.usgs.gov/nwis/iv/?${query}`, { name: "USGS", hosts: ["waterservices.usgs.gov"], missing: [400, 404], timeoutMs: 12_000, maxBytes: 300_000 });
  const series = data?.value?.timeSeries?.find((item) => item.values?.some(({ value }) => value?.length > 0));
  if (!series) return null;
  const last = series.values.flatMap(({ value }) => value ?? []).sort((a, b) => Date.parse(b.dateTime) - Date.parse(a.dateTime))[0];
  if (Number(last.value) === Number(series.variable?.noDataValue)) return null;
  return { value: last.value, unit: series.variable?.unit?.unitCode ?? "", time: Date.parse(last.dateTime), place: series.sourceInfo?.siteName, provisional: last.qualifiers?.includes("P") };
}

async function usgs(id, code, metric) {
  const found = await usgsLatest(id, code).catch(() => usgsOlder(id, code));
  if (!found) throw missing("usgs", id, metric);
  return { ...found, unit: USGS_UNITS[found.unit] ?? found.unit };
}

const TIDE_UNITS = { water_level: "m above mean lower low water", water_temperature: "deg C", air_temperature: "deg C", air_pressure: "hPa", wind: "m/s" };
async function tides(id, code, metric) {
  const [product, field = "v"] = code.split(".");
  const query = new URLSearchParams({ date: "latest", station: id, product, units: "metric", time_zone: "gmt", format: "json", ...(product === "water_level" ? { datum: "MLLW" } : {}) });
  const { data } = await fetchJson(`https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?${query}`, { name: "NOAA", hosts: ["api.tidesandcurrents.noaa.gov"], missing: [400, 404], maxBytes: 50_000 });
  const last = data?.data?.at?.(-1);
  if (!last || typeof last[field] !== "string" || last[field].trim() === "") throw missing("tides", id, metric);
  return { value: last[field], unit: field === "d" ? "degrees" : TIDE_UNITS[product], time: Date.parse(`${last.t.replace(" ", "T")}Z`), place: data.metadata?.name, provisional: true };
}

const BUOY_UNITS = { WDIR: "degrees", WSPD: "m/s", GST: "m/s", WVHT: "m", DPD: "s", PRES: "hPa", ATMP: "deg C", WTMP: "deg C", DEWP: "deg C" };
async function buoy(id, code, metric) {
  const { status, text } = await fetchText(`https://www.ndbc.noaa.gov/data/realtime2/${id}.txt`, { name: "NDBC", hosts: ["www.ndbc.noaa.gov"], maxBytes: 12_000, head: true });
  if (status === 404) throw missing("buoy", id, metric);
  const [head, units, ...rows] = text.split("\n").slice(0, -1).map((line) => line.replace(/^#/, "").trim().split(/\s+/));
  const at = head?.indexOf(code) ?? -1;
  if (head?.[0] !== "YY" || units?.[0] !== "yr" || at === -1) throw unavailable("The buoy file has changed, so I can't read it safely.");
  // The newest rows often leave out waves, so take the latest row that has a value.
  const row = rows.find((cells) => cells.length === head.length && cells[at] !== "MM");
  if (!row) throw missing("buoy", id, metric);
  const [year, month, day, hour, minute] = row;
  return { value: row[at], unit: BUOY_UNITS[code], time: Date.UTC(year, month - 1, day, hour, minute), place: null, provisional: true };
}

const READERS = { usgs, tides, buoy };

export async function readSensor({ sensor, metric: rawMetric }, now = Date.now()) {
  const { network, id } = parseSensor(sensor);
  const metric = parseMetric(rawMetric);
  if (!metric[network]) throw notCovered(`I can't read ${metric.name} from a ${TITLES[network]}. I can read ${METRICS.filter((item) => item[network]).map(({ name }) => name).join(", ")}.`);
  const { value: raw, unit, time, place, provisional } = await whenFree(() => READERS[network](id, metric[network], metric), [1000, 4000]);
  const value = Number(raw);
  if (!Number.isFinite(value) || Number.isNaN(time)) throw unavailable(`${TITLES[network]} ${id} sent an unreadable value. Try again shortly.`);
  const at = new Date(time).toISOString();
  if (now - time > MAX_AGE_MS) throw notFound(`${TITLES[network]} ${id} last reported ${metric.name} at ${at.slice(0, 16).replace("T", " ")} UTC, more than two days ago, so it has no current reading.`);
  const site = place ? ` (${String(place).slice(0, 80)})` : "";
  return {
    sensor: id, network: TITLES[network], site: place ?? null, metric: metric.name, value, unit, observed_at: at, provisional: provisional === true, source: { usgs: "USGS Water Services", tides: "NOAA CO-OPS", buoy: "NOAA NDBC" }[network],
    answer: `${value} ${unit}. That is the ${metric.name} at ${TITLES[network]} ${id}${site}, measured at ${at.slice(0, 16).replace("T", " ")} UTC.${provisional ? " The reading is provisional." : ""}`,
  };
}
