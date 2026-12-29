import { badInput, notCovered } from "../../lib/errors.js";
import { exactPlace, findPlace } from "../weather/places.js";

// Words about weather and time, some of which are also the names of small towns.
const TALK = new Set("weather forecast forecasts storm storms stormy risk alert alerts warning warnings severe thunderstorm thunderstorms typhoon hurricane tornado wind winds windy gust gusts rain rains raining rainy rainfall snow snowy precipitation chance probability odds high highs low lows maximum minimum max min mean temperature temperatures condition conditions sky level score rate assess assessment expected expect likely will be going happen happened hit was were did had have has record recorded historical history past actual actually there any over during within next this coming following last from through until between tomorrow today tonight yesterday morning afternoon evening night overnight weekend week weeks day days hour hours monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec date dates window verify verified confirm check what whats what's how much many hot cold warm bad dangerous strong peak total amount fall fell get got give tell me need know please the a an is are am it in on for of at to and or with by if should could would can do does i i'm my we our you area region local time report outlook hourly daily near around flying travelling traveling going christmas eve year year's holiday".split(" "));
const HOLIDAY = /\b(?:new year['’]?s (?:eve|day)|christmas(?: eve| day)?|halloween|boxing day|valentine['’]?s day)\b/gi;
const NAME = "\\p{Lu}[\\p{L}.'’-]*";
const RUN = new RegExp(`${NAME}(?:(?:\\s+(?:de|da|do|dos|del|la|le|of|upon|and|the)\\s+|\\s+)${NAME})*(?:,\\s*${NAME}(?:\\s+(?:of\\s+)?${NAME})*)*`, "gu");
const talk = (word) => TALK.has(word.toLowerCase().replace(/[.,]+$/, ""));

// The names written with capitals, best first: right after "in" or "for", then the longest.
function names(text) {
  const runs = [...text.matchAll(RUN)].map(({ 0: run, index }) => ({ run, led: /\b(?:in|for|near|at|around|over|to|of|hit)\s+$/i.test(text.slice(0, index)) }));
  const tried = [];
  for (const { run, led } of runs.sort((a, b) => b.led - a.led || b.run.length - a.run.length)) {
    const words = run.split(/\s+/);
    if (words.every(talk)) continue;
    while (words.length > 1 && /^(?:what|what's|will|is|are|how|was|were|did|does|verify|check|give|tell|the|weather|forecast|storm|on|in|for)$/i.test(words[0])) words.shift();
    tried.push(words.join(" "), words.join(" ").split(",").filter((part) => !part.split(/\s+/).filter(Boolean).every(talk)).join(","), words.filter((word) => !talk(word)).join(" "));
  }
  return tried;
}

export function placeIn(given) {
  const text = given.replace(HOLIDAY, " , ").trim();
  const point = /-?\d{1,2}\.\d+\s*°?\s*[NS]?\s*[,; ]\s*-?\d{1,3}\.\d+(?:\s*°?\s*[EW]\b)?/.exec(text);
  if (point) return findPlace(point[0]);
  const plainName = !/[?\d]/.test(text) && !text.split(/[\s,]+/).some((word) => talk(word) && word === word.toLowerCase() && !/^(?:of|the|on|and|in)$/.test(word));
  const whole = plainName ? exactPlace(text) : null;
  if (whole) return whole;
  for (const name of names(text)) {
    const found = name && exactPlace(name);
    if (found) return found;
  }
  if (plainName) {
    const found = findPlace(text);
    // A name that only partly fits is more likely somewhere else.
    if (!text.includes(",") && found.label.split(",")[0].length * 2 < text.length && !found.label.toLowerCase().includes(text.toLowerCase())) throw notCovered(`I don't know a town called ${text.slice(0, 40)}. Try its latitude and longitude.`);
    return found;
  }
  const parts = text.replace(/\b\d[\d:/.-]*(?:st|nd|rd|th|h|hrs?|am|pm|°?[cf])?\b/gi, " , ").split(/[?!,;()]+/).flatMap((part) => part.split(/\s+/).filter(Boolean).reduce((runs, word) => { if (talk(word)) runs.push([]); else runs.at(-1).push(word); return runs; }, [[]])).map((run) => run.join(" ")).filter(Boolean);
  if (parts.length === 0) throw badInput("location must be a town, or latitude and longitude.");
  for (let i = 0; i < parts.length; i += 1) {
    const found = (parts[i + 1] && exactPlace(`${parts[i]}, ${parts[i + 1]}`)) || exactPlace(parts[i]);
    if (found) return found;
  }
  return findPlace(parts.join(", "));
}
