import { countryName, findCountry, plain } from "../../lib/countries.js";
import { exactPlace } from "../weather/places.js";

// Rough middles of the US states and Canadian provinces, for routes that name no town.
const STATES = `alabama AL 32.8 -86.8|alaska AK 61.2 -149.9|arizona AZ 33.4 -112|arkansas AR 34.8 -92.4|california CA 35.5 -119.5|colorado CO 39.7 -105|connecticut CT 41.6 -72.7|delaware DE 39 -75.5|florida FL 28.3 -81.7|georgia GA 33.4 -84|hawaii HI 21.3 -157.9|idaho ID 43.8 -115|illinois IL 41 -88.7|indiana IN 39.9 -86.2|iowa IA 41.9 -93.4|kansas KS 38.4 -97|kentucky KY 37.8 -85.3|louisiana LA 30.5 -91.2|maine ME 44.5 -69.5|maryland MD 39.1 -76.8|massachusetts MA 42.3 -71.6|michigan MI 42.8 -84.4|minnesota MN 45 -93.6|mississippi MS 32.5 -89.8|missouri MO 38.5 -92.3|montana MT 46.6 -110|nebraska NE 41.1 -97.5|nevada NV 37.5 -116|new hampshire NH 43.2 -71.5|new jersey NJ 40.4 -74.4|new mexico NM 35 -106.4|north carolina NC 35.6 -79.6|north dakota ND 47 -99.5|ohio OH 40.2 -82.8|oklahoma OK 35.5 -97.3|oregon OR 44.8 -122.6|pennsylvania PA 40.5 -76.8|rhode island RI 41.7 -71.5|south carolina SC 34 -80.9|south dakota SD 44 -99|tennessee TN 35.9 -86.4|texas TX 31.2 -97.4|utah UT 40.5 -111.8|vermont VT 44.1 -72.7|virginia VA 37.6 -77.6|washington state WA 47.4 -121.8|west virginia WV 38.6 -80.9|wisconsin WI 43.6 -89|wyoming WY 42.5 -106.5|puerto rico PR 18.4 -66.1`.split("|").map((row) => { const [, name, code, lat, lon] = row.match(/^(.*) ([A-Z]{2}) (\S+) (\S+)$/); return { name, code, lat: Number(lat), lon: Number(lon) }; });
const PROVINCES = `ontario 43.9 -79.6|quebec 45.8 -73.3|british columbia 49.4 -122.8|alberta 51.8 -113.8|manitoba 49.9 -97.2|saskatchewan 51.2 -106|nova scotia 44.7 -63.6|new brunswick 46 -66.4|newfoundland 47.6 -52.8`.split("|").map((row) => { const [, name, lat, lon] = row.match(/^(.*) (\S+) (\S+)$/); return { name, lat: Number(lat), lon: Number(lon) }; });
// The first two digits of a US ZIP code, as a rough point.
const ZIP = "01 42.3 -72|02 42.3 -71.2|03 43.2 -71.5|04 44 -69.8|05 44 -72.7|06 41.5 -72.8|07 40.8 -74.2|08 40 -74.7|10 40.8 -73.9|11 40.7 -73.7|12 42.5 -73.8|13 43 -75.9|14 42.9 -78.2|15 40.4 -79.9|16 41.5 -79.5|17 40.2 -76.8|18 41.1 -75.6|19 40 -75.3|20 38.9 -77.1|21 39.2 -76.6|22 38.6 -77.6|23 37.2 -76.8|24 37.3 -80.2|25 38.3 -81.6|26 39.3 -80.2|27 35.9 -79|28 35.2 -80.2|29 34 -81|30 33.8 -84.3|31 32 -83|32 29.8 -82.3|33 26.8 -81|34 27.5 -81.8|35 33.6 -86.8|36 31.8 -86.5|37 35.9 -86|38 34.9 -89.7|39 32 -89.6|40 38 -85.6|41 38 -83.6|42 37.2 -87.2|43 40.2 -82.9|44 41.2 -81.6|45 39.6 -84|46 40.3 -86|47 38.8 -86.6|48 42.6 -83.4|49 43 -85.4|50 41.8 -93.6|51 42.3 -95.8|52 41.8 -91.5|53 43.1 -88.6|54 44.6 -89.6|55 45 -93|56 45.6 -95|57 44 -98.5|58 47 -98.6|59 46.4 -109|60 42 -88|61 40.8 -89.4|62 39 -89.4|63 38.7 -90.8|64 39 -94.4|65 38 -92.8|66 39 -95.8|67 37.9 -98|68 41.1 -96.6|69 41 -101|70 30.1 -90.5|71 32 -92.8|72 35 -92.3|73 35.3 -97.7|74 36 -95.8|75 32.8 -96.4|76 32.5 -97.8|77 29.8 -95.4|78 29 -98.4|79 32.8 -102|80 39.8 -104.8|81 38.4 -105.6|82 42.8 -106.8|83 43.6 -114|84 40.6 -111.9|85 33.2 -112|86 35 -112.8|87 35 -106.8|88 32.6 -105.6|89 37.6 -116|90 34 -118.3|91 34.1 -118|92 33.4 -117.2|93 35.6 -119.4|94 37.8 -122.2|95 37.8 -121.4|96 40.4 -122.2|97 44.8 -122.4|98 47.6 -122.2|99 47.6 -118".split("|").map((row) => row.split(" "));
const HUBS = { "west coast": [34, -118.2, "US"], "us west coast": [34, -118.2, "US"], "east coast": [40.7, -74, "US"], "us east coast": [40.7, -74, "US"], midwest: [41.9, -87.7, "US"], "northern europe": [51.9, 4.5, "NL"], "north europe": [51.9, 4.5, "NL"], europe: [51.9, 4.5, "NL"], "mediterranean": [44.4, 8.9, "IT"], asia: [31.2, 121.5, "CN"], "southeast asia": [1.3, 103.8, "SG"], "south east asia": [1.3, 103.8, "SG"], "west africa": [6.5, 3.4, "NG"], "east africa": [-4, 39.7, "KE"], "middle east": [25, 55.1, "AE"], frankfurt: [50.1, 8.7, "DE"], "hong kong": [22.3, 114.2, "HK"], "los angeles long beach": [33.8, -118.2, "US"], "la": [34, -118.2, "US"], "la lb": [33.8, -118.2, "US"], "apapa": [6.4, 3.4, "NG"], "yantian": [22.6, 114.3, "CN"], "nhava sheva": [18.9, 72.9, "IN"], "port klang": [3, 101.4, "MY"], "laem chabang": [13.1, 100.9, "TH"], "cat lai": [10.8, 106.8, "VN"], "tanjung pelepas": [1.4, 103.5, "MY"] };
const CODES = Object.fromEntries(STATES.map(({ code, name }) => [code, name]));

function stateIn(text) {
  const [, code] = text.match(/\b([A-Z]{2})\b(?:\s+\d{5})?\s*$/) ?? [];
  return STATES.find((state) => state.code === code) ?? null;
}

// One end of a route: a town, state, country or US ZIP code.
export function endOf(raw) {
  const text = raw.replace(/\b(?:the|port of|city of|a|an|my|our|its|customer|address|warehouse|in|zip(?: code)?|postal code|downtown)\b/gi, " ").replace(/[()"']/g, " ").replace(/\s+/g, " ").trim().replace(/^[,.\s]+|[,.\s]+$/g, "");
  if (!text) return null;
  const key = plain(text);
  const zip = text.match(/(?<!\d)(\d{5})(?:-\d{4})?(?!\d)/);
  if (zip) { const [, lat, lon] = ZIP.find(([two]) => zip[1].startsWith(two)) ?? []; if (lat) return { name: text, country: "US", lat: Number(lat), lon: Number(lon), state: zip[1] >= "99500" ? "AK" : /^96[78]/.test(zip[1]) ? "HI" : null }; }
  if (HUBS[key]) { const [lat, lon, country] = HUBS[key]; return { name: text, country, lat, lon, wide: true }; }
  const state = STATES.find(({ name }) => key === name || key === `${name} usa` || key === `${name} us`);
  // Georgia, Washington and New York are more often the state or the city by what else is said.
  if (state) return { name: text, country: state.code === "PR" ? "US" : "US", lat: state.lat, lon: state.lon, state: state.code, wide: true };
  const province = PROVINCES.find(({ name }) => key === name || key === `${name} canada`);
  if (province) return { name: text, country: "CA", lat: province.lat, lon: province.lon, wide: true };
  const land = findCountry(key);
  if (land) return { name: countryName(land), country: land, lat: null, lon: null, wide: true };
  const bc = text.replace(/,?\s*\b(BC|ON|QC|AB|MB|SK|NS|NB|NL)\b\.?$/, ", Canada").replace(/,\s*(?:usa|u\.s\.a?\.?|us)$/i, "").replace(/,?\s*([A-Z]{2})$/, (all, code) => (CODES[code] ? `, ${CODES[code].replace(" state", "")}` : all));
  const town = exactPlace(bc) ?? exactPlace(text);
  if (!town) return null;
  const parts = town.label.split(", ");
  return { name: town.label.replace(", United States", ""), country: findCountry(plain(parts.at(-1))), lat: town.lat, lon: town.lon, state: stateIn(text)?.code ?? STATES.find(({ name }) => parts.length === 3 && plain(parts[1]) === name.replace(" state", ""))?.code ?? null };
}

const STOP = "(?=\\s*(?:$|[.?!;\\n]|,?\\s+(?:by|via|using|with|on|if|when|take|takes|shipped|ship|leaving|sent|under|for|through|usually|and how|and what|is|be|arrive|using|today|tomorrow|this|next|in \\d+|ground|express|before|after|how|what|should|will|can|does|starting|currently|at)\\b))";
const PATTERNS = [
  new RegExp(`\\b(?:from|origin[:\\s]+)\\s*(.{2,45}?)\\s*(?:,|;)?\\s+(?:to|into|reach(?:es|ing)?|get to|and arriving in|destination[:\\s]+|->|→)\\s*(.{2,45}?)${STOP}`, "i"),
  new RegExp(`^\\s*(.{2,45}?)\\s*(?:\\bto\\b|->|→|–|—|=>|\\s-\\s)\\s*(.{2,45}?)${STOP}`, "i"),
  new RegExp(`(?:^|\\s)((?:\\p{Lu}[\\p{L}.]*,? ?){1,4})\\s*(?:\\bto\\b|->|→|–|-)\\s*((?:\\p{Lu}[\\p{L}.]*,? ?){1,4})`, "u"),
  /(?<!\d)(\d{5})\s*(?:to|-|->|→)\s*(\d{5})(?!\d)/,
];
const MONTHS = /^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|Mon|Tue|Wed|Thu|Fri|Sat|Sun|Christmas|New Year)/;
const BACK = new RegExp(`\\bto\\s+(.{2,45}?)\\s+from\\s+(.{2,45}?)${STOP}`, "i");
const INSIDE = /\b(?:within|across|inside|domestic(?:ally)? in|anywhere in|in)\s+(?:the\s+)?((?:contiguous |continental )?(?:US|USA|U\.S\.|United States|UK|United Kingdom|Canada|Germany|France|Australia|India|Nigeria|Japan|China|Italy|Spain|Ireland|Netherlands))\b/i;

export function readRoute(route, text) {
  for (const source of [route, text].filter(Boolean)) {
    const back = source.match(BACK);
    const tries = [...PATTERNS.map((pattern) => source.match(pattern)), back && [back[0], back[2], back[1]]].filter(Boolean);
    for (const [, a, b] of tries) { const ends = [endOf(a), endOf(b)]; if (ends[0]?.country && ends[1]?.country) return ends; }
  }
  // The two ends said apart: "leaves New York on Monday ... in Miami".
  const TOWN = "(\\p{Lu}[\\p{L}'-]+(?: \\p{Lu}[\\p{L}'-]+){0,2}(?:, [A-Z]{2}\\b)?)";
  const leaves = text.match(new RegExp(`\\b(?:[Ff]rom|[Ll]eaves|[Ll]eaving|[Ll]eft|[Oo]ut of)\\s+${TOWN}`, "u"));
  const lands = leaves && [...text.matchAll(new RegExp(`\\b(?:[Ii]n|[Tt]o|[Rr]each(?:es)?|[Aa]t)\\s+${TOWN}`, "gu"))].map(([, name]) => name).filter((name) => name !== leaves[1] && !MONTHS.test(name));
  const picked = !leaves && text.match(new RegExp(`\\b(?:pick\\w*|collect\\w*|sent|ship\\w*|post\\w*|drop\\w*|tender\\w*)\\b[^.?!]{0,50}?\\b(?:in|at)\\s+${TOWN}[^.?!]{0,50}?\\bto\\s+${TOWN}`, "u"));
  if (picked) { const pair = [endOf(picked[1]), endOf(picked[2])]; if (pair[0]?.country && pair[1]?.country) return pair; }
  if (lands?.length) { const pair = [endOf(leaves[1]), lands.map(endOf).find(Boolean)]; if (pair[0]?.country && pair[1]?.country) return pair; }
  const inside = text.match(INSIDE);
  if (inside) { const end = endOf(inside[1].replace(/\b(?:contiguous|continental)\s+/i, "").replace(/\bU\.S\./, "US")); if (end) return [end, end]; }
  const only = text.match(new RegExp(`\\b(?:to|reach|into|from)\\s+(.{2,45}?)${STOP}`, "i"));
  const end = only && endOf(only[1]);
  return end?.country ? [null, end] : null;
}

export function milesBetween(a, b) {
  if ([a, b].some((end) => !end || end.lat === null)) return null;
  const rad = Math.PI / 180;
  const half = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(half));
}
