import { badInput, notCovered } from "../../lib/errors.js";
import { countryName, findCountry } from "../../lib/countries.js";
import { CITIES, REGIONS } from "./cities.js";

export const plain = (text) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ø/g, "o").replace(/ł/g, "l").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, " ").trim();
const title = (key) => key.replace(/(^| )[a-z]/g, (letter) => letter.toUpperCase());
const US_STATES = { "washington dc": "DC", "washington d c": "DC", "d c": "DC" };
const COUNTRY = { uk: "GB", "great britain": "GB", england: "GB", scotland: "GB", wales: "GB", usa: "US", us: "US", america: "US", "u s": "US", "u s a": "US", uae: "AE", "south korea": "KR", korea: "KR", russia: "RU", turkey: "TR", holland: "NL", "czech republic": "CZ", "ivory coast": "CI", vietnam: "VN", drc: "CD" };
// Words around a place in a sentence, some of which are also the names of small towns.
const FILLER = new Set("a an the is it in at of on for to and or what whats how hot cold warm many much degrees degree celsius fahrenheit c f temperature temp temperatures weather current currently now right today outside outdoor air like check tell me give show please report reading local time moment as latest live city town near around be deg get i want know can you its are conditions present here utc gmt value answer using source verify surface".split(" "));
// Short ways people write a big city.
const SHORT = { nyc: "new york city", "new york": "new york city", ny: "new york city", la: "los angeles", sf: "san francisco", "washington dc": "washington", "washington d c": "washington", philly: "philadelphia", vegas: "las vegas", saigon: "ho chi minh city", "mexico df": "mexico city", kiev: "kyiv", bombay: "mumbai" };

function row(at) {
  const start = CITIES.lastIndexOf("\n", at) + 1;
  const [keys, name, country, region, lat, lon, people, capital] = CITIES.slice(start, CITIES.indexOf("\n", at)).split("|");
  const first = keys.split(",")[1];
  return { main: first, name: name || title(first), country, region, lat: Number(lat), lon: Number(lon), people: Number(people), capital: capital === "C" };
}

const regionName = ({ country, region }) => {
  const at = REGIONS.indexOf(`\n${country}.${region}|`);
  return at < 0 ? "" : REGIONS.slice(REGIONS.indexOf("|", at) + 1, REGIONS.indexOf("\n", at + 1));
};

// Every town with this name, largest first. A town whose own name it is comes before a nickname.
function named(key) {
  const found = [];
  for (let at = CITIES.indexOf(`,${key},`); at >= 0 && found.length < 200; at = CITIES.indexOf(`,${key},`, at + 1)) found.push(row(at));
  return found.sort((a, b) => (b.main === key ? 1 : 0) - (a.main === key ? 1 : 0) || b.people - a.people);
}

const countryOf = (text) => COUNTRY[text] ?? (/^[a-z]{2}$/.test(text) && countryName(text.toUpperCase()) ? text.toUpperCase() : findCountry(text));

function fits(town, hint) {
  if (hint === "" || countryOf(hint) === town.country) return true;
  if (US_STATES[hint] === town.region && town.country === "US") return true;
  if (/^(?:US|CA|AU)$/.test(town.country) && town.region.toLowerCase() === hint) return true;
  const region = plain(regionName(town));
  const bare = (name) => name.replace(/ (?:state|province|region|prefecture|county)$/, "");
  return region !== "" && bare(region) === bare(hint);
}

const capitalOf = (code) => {
  for (let at = CITIES.indexOf("|C\n"); at >= 0; at = CITIES.indexOf("|C\n", at + 1)) { const town = row(at); if (town.country === code) return town; }
  return null;
};

function lookUp(parts) {
  const [first, ...hints] = parts;
  const key = SHORT[first] ?? first;
  const towns = named(key).concat(key.endsWith(" city") ? named(key.slice(0, -5)) : []);
  const fitting = towns.filter((town) => hints.every((hint) => fits(town, hint)));
  return fitting[0] ?? null;
}

const label = (town) => ({ label: [town.name, /^(?:US|CA|AU)$/.test(town.country) ? regionName(town) : "", countryName(town.country)].filter((part, i, all) => part && all.indexOf(part) === i).join(", "), lat: town.lat, lon: town.lon });

// A place written as just its name, with or without its region or country. Null when it isn't one.
export function exactPlace(text) {
  const parts = text.replace(/\(([^)]*)\)/g, ", $1").split(",").map(plain).filter(Boolean);
  if (parts.length === 0) return null;
  const words = parts[0].split(" ");
  let town = lookUp(parts);
  for (let cut = words.length - 1; cut > 0 && !town; cut -= 1) town = lookUp([words.slice(0, cut).join(" "), words.slice(cut).join(" "), ...parts.slice(1)]);
  return town ? label(town) : null;
}

export function findPlace(text) {
  const point = text.replace(/\b(?:lat|lon|lng|latitude|longitude)\b[\s:=]*/gi, "").match(/(-?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?(?![\d.])/i);
  if (point && (point[1].includes(".") || point[3].includes(".") || point[2] || /^\s*-?\d+\s*,\s*-?\d+\s*$/.test(text))) {
    const lat = Number(point[1]) * (/s/i.test(point[2] ?? "") ? -1 : 1);
    const lon = Number(point[3]) * (/w/i.test(point[4] ?? "") ? -1 : 1);
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) throw badInput("Those coordinates are off the map.");
    return { label: `${lat}, ${lon}`, lat, lon };
  }
  const parts = text.replace(/\(([^)]*)\)/g, ", $1").split(",").map(plain).filter(Boolean);
  if (parts.length === 0) throw badInput("location must be a town, or latitude and longitude.");
  const direct = lookUp(parts);
  if (direct) return label(direct);
  // The hint may follow with no comma, as in "Austin Texas".
  const words = parts[0].split(" ");
  for (let cut = words.length - 1; cut > 0; cut -= 1) {
    const town = lookUp([words.slice(0, cut).join(" "), words.slice(cut).join(" "), ...parts.slice(1)]);
    if (town) return label(town);
  }
  if (parts.length === 1 || parts.length > 3) {
    const land = countryOf(parts[0]);
    const capital = land && capitalOf(land);
    if (capital) return label(capital);
  }
  // A sentence: the longest run of words that names a town, with what follows as a hint.
  const said = plain(text).split(" ").slice(0, 40);
  const useful = said.map((word) => !FILLER.has(word) && word.length > 1);
  for (let size = Math.min(4, said.length); size > 0; size -= 1) {
    let best = null;
    for (let i = 0; i + size <= said.length; i += 1) {
      const run = said.slice(i, i + size);
      if (!useful[i] || !(useful[i + size - 1] || (size > 1 && /^(?:town|city)$/.test(said[i + size - 1])))) continue;
      const rest = said.slice(i + size);
      let town = null;
      for (let next = Math.min(3, rest.length); next > 0 && !town; next -= 1) if (useful[i + size]) town = lookUp([run.join(" "), rest.slice(0, next).join(" ")]);
      town ??= lookUp([run.join(" ")]);
      if (town && (!best || town.people > best.people)) best = town;
    }
    if (best) return label(best);
  }
  const land = said.map((_, i) => countryOf(said.slice(i, i + 2).join(" ")) ?? (useful[i] && said[i].length > 3 ? countryOf(said[i]) : null)).find(Boolean);
  const capital = land && capitalOf(land);
  if (capital) return label(capital);
  throw notCovered(`I don't know a town called ${text.slice(0, 40)}. Try its latitude and longitude.`);
}
