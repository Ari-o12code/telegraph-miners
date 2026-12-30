import { addDays, findDates, findMonth } from "../../lib/dates.js";
import { badInput, notCovered, unavailable } from "../../lib/errors.js";
import { fetchJson, whenFree } from "../../lib/upstream.js";
import { locate } from "./place.js";
import { readWindow, toUtm } from "./raster.js";

const HOST = "earth-search.aws.element84.com";
const FIRST = "2017-04-01";
const STEP = 80;
// Sentinel-2's own label for each pixel.
const VEGETATION = 4;
const BARE = 5;
const WATER = 6;
const SNOW = 11;
const CLOUD = new Set([3, 8, 9, 10]);
const CLEAR = new Set([VEGETATION, BARE, WATER, SNOW, 2, 7]);

const iso = (time) => new Date(time).toISOString().slice(0, 10);
const percent = (share) => (share > 0 && share < 0.005 ? "under 1%" : `${Math.round(share * 100)}%`);
const area = (hectares) => (hectares < 1 ? "Almost no land" : hectares >= 1000 ? `About ${(hectares / 100).toFixed(1)} km²` : `About ${Math.round(hectares).toLocaleString("en")} hectares`);
const small = (text) => text.replace(/^A/, "a");

async function scenes(place, [first, last], order, most) {
  const { data } = await whenFree(() => fetchJson(`https://${HOST}/v1/search`, {
    hosts: [HOST], name: "The Sentinel-2 catalogue", method: "POST", headers: { "content-type": "application/json" }, timeoutMs: 12_000, maxBytes: 6_000_000,
    body: JSON.stringify({ collections: ["sentinel-2-l2a"], intersects: { type: "Point", coordinates: [place.lon, place.lat] }, datetime: `${first}T00:00:00Z/${last}T23:59:59Z`, query: { "eo:cloud_cover": { lt: most } }, sortby: [order], limit: 5 }),
  }), [1000, 3000]);
  if (!Array.isArray(data?.features)) throw unavailable("The Sentinel-2 catalogue sent an unreadable answer. Try again shortly.");
  return data.features.filter(({ assets, properties }) => assets?.scl?.["proj:transform"] && (properties["proj:epsg"] || properties["proj:code"]));
}

function classes({ pixels }) {
  const count = { vegetation: 0, bare: 0, water: 0, snow: 0, cloud: 0, other: 0, seen: 0, clear: 0 };
  for (const value of pixels) {
    if (value === 0 || value === 1) continue;
    count.seen += 1;
    if (CLOUD.has(value)) { count.cloud += 1; continue; }
    count.clear += 1;
    if (value === VEGETATION) count.vegetation += 1;
    else if (value === BARE) count.bare += 1;
    else if (value === WATER) count.water += 1;
    else if (value === SNOW) count.snow += 1;
    else count.other += 1;
  }
  return count;
}

// The first scene in the list whose window is mostly free of cloud, or the clearest one tried.
async function clearest(list, place, size, enough = 0.8) {
  let best = null;
  for (const scene of list.slice(0, 3)) {
    const { scl } = scene.assets;
    const epsg = Number(scene.properties["proj:epsg"] ?? String(scene.properties["proj:code"]).replace(/\D/g, ""));
    const spot = { ...toUtm(place.lat, place.lon, epsg), size, step: STEP };
    const map = await readWindow(scl.href, spot, scl["proj:transform"], scl["proj:shape"][1]);
    const count = classes(map);
    const clear = count.clear / map.pixels.length;
    if (!best || clear > best.clear) best = { scene, spot, map, count, clear, date: scene.properties.datetime.slice(0, 10) };
    if (clear >= enough) break;
  }
  return best;
}

async function greenness({ scene, spot }) {
  const read = (key) => { const asset = scene.assets[key]; return readWindow(asset.href, spot, asset["proj:transform"] ?? [10, 0, scene.assets.scl["proj:transform"][2], 0, -10, scene.assets.scl["proj:transform"][5]], asset["proj:shape"]?.[1] ?? 10_980); };
  const [red, near] = await Promise.all([read("red"), read("nir")]);
  if (red.side !== near.side) return null;
  return Float32Array.from(red.pixels, (r, i) => (r && near.pixels[i] ? (near.pixels[i] - r) / (near.pixels[i] + r) : NaN));
}

// What changed between two windows over the pixels that both see clearly.
export function compare(now, then) {
  const side = Math.min(now.map.side, then.map.side);
  const out = { both: 0, lost: 0, gained: 0, waterLost: 0, waterGained: 0, bareGained: 0, hectares: (now.map.scale ** 2) / 10_000 };
  for (let y = 0; y < side; y += 1) for (let x = 0; x < side; x += 1) {
    const i = y * now.map.side + x;
    const j = y * then.map.side + x;
    const a = now.map.pixels[i];
    const b = then.map.pixels[j];
    if (!CLEAR.has(a) || !CLEAR.has(b)) continue;
    out.both += 1;
    if (a === WATER && b !== WATER) out.waterGained += 1;
    if (b === WATER && a !== WATER) out.waterLost += 1;
    if (a === BARE && b === VEGETATION) out.bareGained += 1;
    if (now.green && then.green && a !== WATER && b !== WATER) {
      const shift = now.green[i] - then.green[j];
      if (then.green[j] > 0.4 && shift < -0.2) out.lost += 1;
      if (now.green[i] > 0.4 && shift > 0.2) out.gained += 1;
    }
  }
  return out;
}

// Which dates a question is about: the newest view, a day or month, or two years to compare.
export function readWhen(text, today) {
  const { dates } = findDates(text, () => Number(today.slice(0, 4)));
  const past = dates.filter((date) => date <= today && date >= FIRST);
  const years = [...text.matchAll(/\b(20[12]\d)\b/g)].map(([, year]) => Number(year)).filter((year) => year >= 2015 && year <= Number(today.slice(0, 4)));
  if (past.length > 1) return { now: past.at(-1), then: past[0] };
  if (past.length === 1) return { now: past[0], then: null };
  const month = findMonth(text);
  if (month && month[0] <= today && month[0] >= FIRST) return { now: month[1] < today ? addDays(month[0], 14) : today, then: null };
  const [low, high] = [Math.min(...years), Math.max(...years)];
  const season = (year) => (year === Number(today.slice(0, 4)) ? today : `${year}-${today.slice(5) === "02-29" ? "02-28" : today.slice(5)}`);
  if (years.length && low < high) return { now: season(high), then: season(Math.max(low, 2017)) };
  if (years.length && low < Number(today.slice(0, 4))) return /\bsince\b|\bfrom\b|\bcompared?\b/i.test(text) ? { now: today, then: season(Math.max(low, 2017)) } : { now: season(low), then: null };
  return { now: today, then: null };
}

const TOPICS = [
  ["fire", /\b(?:wild)?fires?\b|\bburn(?:ed|t|ing)?\b|\bscars?\b/i], ["forest", /\bdeforest\w*|\bforests?\b|\blogging\b|\bclearing\b|\btrees?\b|\brainforest\b/i], ["flood", /\bflood\w*|\binundat\w*/i],
  ["water", /\bwater\b|\breservoirs?\b|\blakes?\b|\bshr[iau]nk\w*|\bdrought\b|\bshoreline\b|\bcoast\w*|\briver\b/i], ["building", /\bconstruct\w*|\burban\b|\bbuil[dt]\w*|\bexpan\w*|\bdevelopment\b|\bmin(?:e|es|ing)\b|\bquarry\b|\bfacility\b/i],
  ["crops", /\bcrop\w*\b|\bvineyards?\b|\borchards?\b|\bplantations?\b|\bpastures?\b|\bhealthy?\b|\bfarm\w*|\bagricultur\w*|\bfields?\b|\bvegetation\b|\bndvi\b|\bharvest\b|\birrigat\w*/i], ["snow", /\bsnow\b|\bice\b|\bglaciers?\b/i], ["cloud", /\bclouds?\b|\bcloudy\b|\bsky\b/i],
  ["ships", /\bships?\b|\bvessels?\b|\bcontainers?\b|\btankers?\b|\baircraft\b|\bplanes?\b|\bcars?\b|\bvehicles?\b|\btrucks?\b/i],
];

const CHANGE = /\bchang\w*|\bsince\b|\bbetween\b|\bcompar\w*|\bshr[iau]nk\w*|\bgr[eo]w\w*|\bexpan\w*|\bprogress\w*|\bloss\b|\blost\b|\bdeforest\w*|\btrend\b|\bover the\b|\bincreas\w*|\bdecreas\w*|\bdeclin\w*|\bclear(?:ing|ed)\b|\bflood\w*|\bburn\w*|\bfires?\b|\brece(?:de|ding)\w*|\brising\b|\bdropp?\w*|\bfrom 20\d\d\b|\bnew\b/i;

export async function analyse({ location, question = "" }, now = Date.now()) {
  if (location.trim().length < 2) throw badInput("Name a place, or give its latitude and longitude.");
  const today = iso(now);
  const text = `${question} ${location}`;
  const place = await locate(location);
  const size = place.wide ? 20_000 : 10_000;
  const when = readWhen(text.replace(/-?\d{1,3}\.\d+/g, " "), today);
  const newest = { field: "properties.datetime", direction: "desc" };
  const clear = { field: "properties.eo:cloud_cover", direction: "asc" };
  const fresh = when.now === today;
  let list = await scenes(place, [addDays(when.now, fresh ? -60 : -25), fresh ? today : addDays(when.now, 25) > today ? today : addDays(when.now, 25)], fresh ? newest : clear, 60);
  if (!list.length) list = await scenes(place, [addDays(when.now, -200), when.now], clear, 101);
  if (!list.length) throw notCovered(`Sentinel-2 has no usable image of ${place.label} around ${when.now}.`);
  const earlier = when.then ?? addDays(when.now, -365);
  const [view, before] = await Promise.all([
    clearest(list, place, size),
    earlier < FIRST ? null : scenes(place, [addDays(earlier, -45), addDays(earlier, 20)], clear, 60).then((old) => (old.length ? clearest(old, place, size) : null)).catch(() => null),
  ]);
  const [green, old] = await Promise.all([greenness(view).catch(() => null), before ? greenness(before).catch(() => null) : null]);
  view.green = green;
  if (before) before.green = old;
  return report({ place, size, view, before: before && before.clear > 0.3 && before.date !== view.date ? before : null, text });
}

export function report({ place, size, view, before, text }) {
  const { count } = view;
  const known = count.vegetation + count.bare + count.water + count.snow;
  const share = (key) => count[key] / Math.max(1, known);
  const km = size / 1000;
  const cover = [["vegetation", share("vegetation")], ["bare ground or buildings", share("bare")], ["water", share("water")], ["snow or ice", share("snow")]].filter(([name, value]) => value >= (name === "snow or ice" ? 0.02 : 0.005)).sort((a, b) => b[1] - a[1]);
  const cloudy = count.cloud / Math.max(1, count.seen);
  const usable = view.green ? [...view.green].filter((value, i) => !Number.isNaN(value) && view.map.pixels[i] !== WATER && CLEAR.has(view.map.pixels[i])) : [];
  const ndvi = usable.length > 50 ? usable.reduce((sum, value) => sum + value, 0) / usable.length : null;
  const parts = `Land cover in the ${km} km square: ${cover.length ? cover.map(([name, value]) => `${name} ${percent(value)}`).join(", ") : "hidden by cloud"}`;
  const findings = [parts];
  if (ndvi !== null) findings.push(`Vegetation index (NDVI) on land averages ${ndvi.toFixed(2)}, which is ${ndvi > 0.6 ? "dense, healthy growth" : ndvi > 0.4 ? "moderate growth" : ndvi > 0.2 ? "sparse growth" : "very little growth"}`);
  const topics = TOPICS.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
  let lead = "";
  if (before) {
    const change = compare(view, before);
    const ha = (pixels) => pixels * change.hectares;
    const part = (pixels) => pixels / Math.max(1, change.both);
    const net = change.waterGained - change.waterLost;
    const since = `since ${before.date}`;
    const water = Math.abs(part(net)) < 0.005 ? `Water cover is about the same as on ${before.date}` : `Water cover has ${net > 0 ? "grown" : "shrunk"} by ${small(area(Math.abs(ha(net))))} ${since}`;
    const leaves = change.lost + change.gained === 0 && !view.green ? null : part(change.lost) < 0.01 && part(change.gained) < 0.01 ? `Vegetation is about the same as on ${before.date}` : `${area(ha(change.lost))} lost green cover and ${small(area(ha(change.gained)))} gained it ${since}`;
    const ground = part(change.bareGained) < 0.005 ? `Little vegetation has turned into bare or built-up ground ${since}` : `${area(ha(change.bareGained))} turned from vegetation into bare or built-up ground ${since}`;
    const wet = [view, before].every(({ count: one }) => one.water > one.clear * 0.02) || topics.some((topic) => ["water", "flood"].includes(topic));
    const land = share("water") < 0.97;
    findings.push(...[wet ? water : null, land ? leaves : null, land ? ground : null].filter(Boolean));
    if (CHANGE.test(text)) lead = topics.some((topic) => ["water", "flood"].includes(topic)) ? water : topics.includes("building") ? ground : topics.some((topic) => ["forest", "crops", "fire"].includes(topic)) ? leaves ?? ground : wet && net && Math.abs(part(net)) > part(change.lost + change.gained) ? water : leaves ?? ground;
  } else findings.push("No clear earlier image of the same season was found to compare with");
  if (!lead && topics.some((topic) => ["water", "flood"].includes(topic))) lead = `Open water covers ${percent(share("water"))} of the visible ground`;
  if (!lead && topics.includes("crops") && ndvi !== null) lead = `Vegetation here is ${ndvi > 0.6 ? "dense and healthy" : ndvi > 0.4 ? "moderate" : ndvi > 0.2 ? "sparse" : "very thin"}, with an average NDVI of ${ndvi.toFixed(2)} on land`;
  if (!lead && topics.includes("forest")) lead = `Vegetation covers ${percent(share("vegetation"))} of the visible ground`;
  if (!lead && topics.includes("building")) lead = `Bare ground or buildings cover ${percent(share("bare"))} of the visible ground`;
  if (topics.includes("snow")) lead = `Snow or ice covers ${percent(share("snow"))} of the visible ground`;
  if (topics.includes("cloud")) lead = `Cloud or its shadow hides ${percent(cloudy)} of the square`;
  findings.push(`Cloud or its shadow hides ${percent(cloudy)} of the square in this image`);
  const uncounted = "Single ships, vehicles and aircraft can't be counted reliably in Sentinel-2's images, where one pixel is 10 metres wide";
  if (topics.includes("ships")) findings.push(uncounted);
  if (topics.includes("ships") && /\bhow many\b|\bcount\b|\bnumber of\b/i.test(text)) lead = uncounted;
  const at = `${Math.abs(place.lat).toFixed(2)}°${place.lat < 0 ? "S" : "N"}, ${Math.abs(place.lon).toFixed(2)}°${place.lon < 0 ? "W" : "E"}`;
  const main = cover[0];
  const summary = `${lead ? `${lead}. ` : ""}The ${km} km square around ${/^[-\d]/.test(place.label) ? at : `${place.label} (${at})`} is ${main ? `mostly ${main[0]} (${percent(main[1])})` : "hidden by cloud"} in Sentinel-2's image of ${view.date}${cover.length > 1 ? `, with ${cover.slice(1).map(([name, value]) => `${name} ${percent(value)}`).join(", ")}` : ""}.`;
  const rest = findings.slice(1).filter((line) => line !== lead).map((line) => `${line}.`).join(" ");
  const brief = [`date: ${view.date}`, ...cover.slice(0, 2).map(([name, value]) => `${name.split(" ")[0]}: ${percent(value)}`), `cloud: ${percent(cloudy)}`].join(", ").slice(0, 80);
  return {
    location: place.label, latitude: place.lat, longitude: place.lon, capture_date: view.date, compared_with: before?.date ?? null, satellite: "Sentinel-2", resolution_m: 10, findings, summary, brief,
    image_url: view.scene.assets.thumbnail?.href ?? null, source: "Contains modified Copernicus Sentinel data",
    answer: `${summary} ${rest}${place.about ? ` ${place.about}` : ""}`.replace(/\s+/g, " ").trim(),
  };
}
