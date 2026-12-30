import { notCovered, unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";
import { exactPlace, findPlace, plain } from "../weather/places.js";

const WIKI = "en.wikipedia.org";
const DATA = "www.wikidata.org";
const MAP = "nominatim.openstreetmap.org";
const FILLER = /\b(?:recent|latest|current|new|satellite|imagery|images?|photos?|view|views|of|the|near|around|at|in|area|site|region|zone|city|from|space|sentinel(?:-?2)?|landsat|analy[sz]e|show|what|does|is|are|has|have|and|to|a|an|coordinates?|please|for)\b/gi;

const NATURE = /\b(?:lake|sea|ocean|port|harbou?r|forest|rainforest|delta|river|desert|bay|canal|glacier|mount|mountains?|volcano|islands?|dam|reservoir|airport|valley|gulf|strait|park|reserve|basin|coast|peninsula|mine|quarry|field|plant|gigafactory|stadium|base|bridge|reef|falls|plateau|wetlands?|marsh|swamp|savanna|region|province|spaceport|refinery|terminal|farm|dam)\b/i;

export const words = (text) => new Set(plain(text).split(" ").filter((word) => word.length > 2));
const tidy = (text, max) => String(text ?? "").replace(/\s*\([^()]*(?:\([^()]*\)[^()]*)*\)/g, "").replace(/\s*[\u2013-\u2015]\s*/g, ", ").replace(/\s+/g, " ").trim().slice(0, max);
export const firstSentence = (text) => tidy(tidy(text, 700).match(/^.{40,}?[.!?](?=\s+[A-Z]|$)/)?.[0] ?? "", 320);

const wiki = (query) => whenFree(() => fetchJson(`https://${WIKI}/w/api.php?${new URLSearchParams({ action: "query", format: "json", formatversion: "2", prop: "coordinates|extracts|pageprops", ppprop: "wikibase_item", coprop: "type|dim", exintro: "1", explaintext: "1", exsentences: "3", ...query })}`, { hosts: [WIKI], name: "Wikipedia", timeoutMs: 8000, cf: edgeCache(86_400) }).then(({ data }) => (data?.query?.pages ?? []).sort((a, b) => a.index - b.index)), [700, 2000, 5000]);

// OpenStreetMap's search, for when Wikipedia is busy or has no such page.
async function onMap(text) {
  const { data } = await whenFree(() => fetchJson(`https://${MAP}/search?${new URLSearchParams({ q: text, format: "jsonv2", limit: "1", "accept-language": "en" })}`, { hosts: [MAP], name: "OpenStreetMap", timeoutMs: 8000, cf: edgeCache(604_800) }), [1500]);
  const [one] = Array.isArray(data) ? data : [];
  if (!one) return null;
  const [south, north] = (one.boundingbox ?? []).map(Number);
  return { label: tidy(one.name || one.display_name.split(",")[0], 80), lat: Number(one.lat), lon: Number(one.lon), about: "", wide: north - south > 0.4 };
}

async function pointOf(item) {
  const { data } = await fetchJson(`https://${DATA}/w/api.php?${new URLSearchParams({ action: "wbgetclaims", entity: item, property: "P625", format: "json" })}`, { hosts: [DATA], name: "Wikidata", timeoutMs: 6000, cf: edgeCache(86_400) });
  const value = data?.claims?.P625?.[0]?.mainsnak?.datavalue?.value;
  return value ? { lat: value.latitude, lon: value.longitude } : null;
}

// Where a place is, with a sentence about it. Coordinates and known towns need no lookup.
export async function locate(location) {
  // "farmland near Kano" is about Kano, and Lake Chad Basin is looked up as the lake.
  const text = location.replace(/\s+/g, " ").trim().replace(/^(?:the )?[\p{Ll}\s-]{3,40}\b(?:near|around|outside|surrounding|close to|(?:north|south|east|west) of|in)\s+(?=(?:the )?\p{Lu})/u, "").replace(/^(Lake \p{Lu}[\p{L}'-]+)(?: (?:Basin|region|area|shoreline|surface))+\b/u, "$1");
  const digits = /-?\d{1,2}\.\d+\s*°?\s*[NS]?\s*[,; ]\s*-?\d{1,3}\.\d+/i.test(text) || /\d\s*°\s*[NS]/i.test(text);
  if (digits) return { ...findPlace(text), about: "" };
  const wanted = text.replace(FILLER, " ").replace(/\s+/g, " ").trim() || text;
  // A feature such as Lake Chad or the Black Forest can share its name with a small town.
  const town = NATURE.test(text.split(",")[0]) ? null : exactPlace(text);
  const pages = await wiki({ generator: "search", gsrsearch: town ? town.label : wanted, gsrlimit: "6", exlimit: "6", colimit: "6" }).catch(() => null);
  if (town) {
    const near = pages?.find(({ coordinates, title }) => coordinates && plain(town.label).includes(plain(title.split(",")[0])) && Math.abs(coordinates[0].lat - town.lat) < 0.7 && Math.abs(coordinates[0].lon - town.lon) < 0.9);
    return { label: town.label, lat: town.lat, lon: town.lon, about: firstSentence(near?.extract) };
  }
  const asked = words(wanted);
  const scored = (pages ?? []).map((page, order) => {
    const own = [...words(page.title.replace(/\(.*?\)/g, ""))];
    const hit = own.filter((word) => asked.has(word)).length;
    return { page, score: (own.length ? hit / own.length : 0) * 2 + (asked.size ? hit / asked.size : 0) * 2 - order * 0.15 };
  }).sort((a, b) => b.score - a.score);
  for (const { page, score } of scored) {
    if (score < 1.2) break;
    const at = page.coordinates?.[0] ?? (page.pageprops?.wikibase_item ? await pointOf(page.pageprops.wikibase_item).catch(() => null) : null);
    if (at) return { label: page.title, lat: at.lat, lon: at.lon, about: firstSentence(page.extract), wide: Number(at.dim) > 50_000 || /waterbody|forest|adm1st|country|glacier|landmark:region/.test(at.type ?? "") || /\b(?:sea|lake|desert|delta|glacier|rainforest|forest|reservoir|basin|national park)\b/i.test(page.title) };
  }
  const mapped = await onMap(wanted).catch(() => undefined);
  if (mapped && [...words(mapped.label)].some((word) => asked.has(word))) return mapped;
  if (!pages && mapped === undefined) throw unavailable("The place lookups are busy. Try again shortly, or send latitude and longitude.");
  let place = null;
  try { place = findPlace(wanted); } catch { /* no such town */ }
  const own = place ? [...words(place.label.split(",")[0])] : [];
  if (!own.some((word) => asked.has(word)) || own.length * 2 < asked.size) throw notCovered(`I don't know a place called ${text.slice(0, 60)}. Try its latitude and longitude.`);
  return { ...place, about: "" };
}
