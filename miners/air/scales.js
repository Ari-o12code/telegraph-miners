import { POLLUTANTS, indexFor, levelOf } from "./index-table.js";

// National indexes beside the US one. Tops are in µg/m³, and in mg/m³ for carbon monoxide.
const BANDS = {
  india: { name: "India's NAQI", steps: [[0, 50, "Good"], [51, 100, "Satisfactory"], [101, 200, "Moderate"], [201, 300, "Poor"], [301, 400, "Very Poor"], [401, 500, "Severe"]], tops: { pm2_5: [30, 60, 90, 120, 250, 380], pm10: [50, 100, 250, 350, 430, 510], nitrogen_dioxide: [40, 80, 180, 280, 400, 520], sulphur_dioxide: [40, 80, 380, 800, 1600, 2100], carbon_monoxide: [1, 2, 10, 17, 34, 46], ozone: [50, 100, 168, 208, 748, 940] } },
  china: { name: "China's AQI", steps: [[0, 50, "Excellent"], [51, 100, "Good"], [101, 150, "Lightly Polluted"], [151, 200, "Moderately Polluted"], [201, 300, "Heavily Polluted"], [301, 400, "Severely Polluted"], [401, 500, "Severely Polluted"]], tops: { pm2_5: [35, 75, 115, 150, 250, 350, 500], pm10: [50, 150, 250, 350, 420, 500, 600], nitrogen_dioxide: [40, 80, 180, 280, 565, 750, 940], sulphur_dioxide: [50, 150, 475, 800, 1600, 2100, 2620], carbon_monoxide: [2, 4, 14, 24, 36, 48, 60], ozone: [100, 160, 215, 265, 800, 1000, 1200] } },
};
const EU = { name: "the European index", levels: ["Good", "Fair", "Moderate", "Poor", "Very poor", "Extremely poor"], tops: { pm2_5: [5, 15, 50, 90, 140], pm10: [15, 45, 120, 195, 270], nitrogen_dioxide: [10, 25, 60, 100, 150], ozone: [60, 100, 120, 160, 180], sulphur_dioxide: [20, 40, 125, 190, 275] } };
const UK = { name: "the UK's Daily Air Quality Index", tops: { pm2_5: [11, 23, 35, 41, 47, 53, 58, 64, 70], pm10: [16, 33, 50, 58, 66, 75, 83, 91, 100], ozone: [33, 66, 100, 120, 140, 160, 187, 213, 240], nitrogen_dioxide: [67, 134, 200, 267, 334, 400, 467, 534, 600], sulphur_dioxide: [88, 177, 266, 354, 443, 532, 710, 887, 1064] } };
// The US steps for PM2.5 before May 2024.
const OLD_US = [12, 35.4, 55.4, 150.4, 250.4, 500.4];
const US_STEPS = [[0, 50], [51, 100], [101, 150], [151, 200], [201, 300], [301, 500]];

export function scaleFor(text) {
  if (/\bnaqi\b|\bcpcb\b|\bindia\w*(?:'s)?\b[^.?]{0,30}\b(?:aqi|index|scale|standard)/i.test(text)) return "india";
  if (/\bchin(?:a|ese)\b[^.?]{0,30}\b(?:aqi|index|scale|standard)|\bHJ\s?633/i.test(text)) return "china";
  if (/\beaqi\b|\beuropean (?:air quality )?(?:index|aqi|scale)\b|\beu index\b/i.test(text)) return "eu";
  if (/\bdaqi\b|\bdaily air quality index\b/i.test(text)) return "uk";
  if (/\b(?:old|former|previous|pre-?2024|before (?:may )?2024|2012)\b[^.?]{0,30}\b(?:breakpoints?|steps|table|scale|aqi)|\b(?:breakpoints?|table)\b[^.?]{0,30}\b(?:before (?:may )?2024|2012)\b/i.test(text)) return "old";
  return "us";
}

const line = (value, low, top, from, to) => Math.round(((to - from) / (top - low)) * (value - low) + from);
// One pollutant's index on a scale. µg is its concentration in µg/m³.
export function scored(scale, key, µg) {
  const { mass } = POLLUTANTS[key];
  if (scale === "us") { const aqi = indexFor(key, mass ? µg / mass : µg); return { aqi, category: levelOf(aqi).category }; }
  if (scale === "old") {
    if (key !== "pm2_5") return scored("us", key, µg);
    const cut = Math.floor(µg * 10 + 1e-9) / 10;
    const step = OLD_US.findIndex((top) => cut <= top);
    const aqi = step === -1 ? 500 : line(cut, step === 0 ? 0 : OLD_US[step - 1] + 0.1, OLD_US[step], ...US_STEPS[step]);
    return { aqi, category: levelOf(aqi).category };
  }
  const value = key === "carbon_monoxide" ? µg / 1000 : µg;
  if (scale === "eu" || scale === "uk") {
    const tops = (scale === "eu" ? EU : UK).tops[key];
    if (!tops) return null;
    const at = tops.findIndex((top) => value <= top);
    const level = at === -1 ? tops.length : at;
    return scale === "eu" ? { aqi: level + 1, category: EU.levels[level] } : { aqi: level + 1, category: level < 3 ? "Low" : level < 6 ? "Moderate" : level < 9 ? "High" : "Very High" };
  }
  const { steps, tops } = BANDS[scale];
  const step = tops[key].findIndex((top) => value <= top);
  if (step === -1) return { aqi: 500, category: steps.at(-1)[2] };
  const [from, to, category] = steps[step];
  return { aqi: line(value, step === 0 ? 0 : tops[key][step - 1], tops[key][step], from === 0 ? 0 : from - 1, to), category };
}
export const scaleName = (scale) => ({ us: "the US scale", old: "the US scale as it was before May 2024", eu: EU.name, uk: UK.name })[scale] ?? BANDS[scale].name;
