// The US EPA's AQI steps, with the PM2.5 steps in force since May 2024. Each row: low, high, index low, index high.
const STEPS = [[0, 50], [51, 100], [101, 150], [151, 200], [201, 300], [301, 500]];
const TABLE = {
  pm2_5: { name: "PM2.5", unit: "µg/m³", keep: 1, tops: [9, 35.4, 55.4, 125.4, 225.4, 325.4], period: "24-hour average" },
  pm10: { name: "PM10", unit: "µg/m³", keep: 0, tops: [54, 154, 254, 354, 424, 604], period: "24-hour average" },
  ozone: { name: "ozone", unit: "ppb", keep: 0, tops: [54, 70, 85, 105, 200, 604], period: "8-hour average", mass: 1.96 },
  nitrogen_dioxide: { name: "nitrogen dioxide", unit: "ppb", keep: 0, tops: [53, 100, 360, 649, 1249, 2049], period: "1-hour average", mass: 1.88 },
  sulphur_dioxide: { name: "sulphur dioxide", unit: "ppb", keep: 0, tops: [35, 75, 185, 304, 604, 1004], period: "1-hour average", mass: 2.62 },
  carbon_monoxide: { name: "carbon monoxide", unit: "ppm", keep: 1, tops: [4.4, 9.4, 12.4, 15.4, 30.4, 50.4], period: "8-hour average", mass: 1145 },
};
export const POLLUTANTS = TABLE;
const LEVELS = [
  [50, "Good", "The air is clean enough for everyone to be outside as usual."],
  [100, "Moderate", "Most people can be outside as usual. Anyone unusually sensitive should take it easier if they notice symptoms."],
  [150, "Unhealthy for Sensitive Groups", "Children, older people and anyone with asthma, heart or lung disease should cut long or hard exercise outdoors. Others are unlikely to be affected."],
  [200, "Unhealthy", "Everyone should cut long or hard exercise outdoors, and sensitive people should move it indoors. A fitted N95 or FFP2 mask helps against particles."],
  [300, "Very Unhealthy", "Everyone should avoid hard exercise outdoors and sensitive people should stay in, with windows shut and an air cleaner on. Wear a fitted N95 or FFP2 mask outside."],
  [Infinity, "Hazardous", "Everyone should stay indoors with windows shut and an air cleaner on, and wear a fitted N95 or FFP2 mask if they must go out."],
];
export function levelOf(aqi) { const [, category, advice] = LEVELS.find(([top]) => Math.round(aqi) <= top); return { category, advice }; }
export const RANGES = [["Good", "0 to 50"], ["Moderate", "51 to 100"], ["Unhealthy for Sensitive Groups", "101 to 150"], ["Unhealthy", "151 to 200"], ["Very Unhealthy", "201 to 300"], ["Hazardous", "301 and above"]];
// The European index in the bands that its agency publishes.
export const european = (value) => ["Good", "Fair", "Moderate", "Poor", "Very poor", "Extremely poor"][Math.min(5, Math.max(0, Math.ceil(value / 20) - 1))];

// The index for one concentration, by the EPA's straight line inside each step.
export function indexFor(key, value) {
  const { tops, keep } = TABLE[key];
  const cut = Math.floor(value * 10 ** keep + 1e-9) / 10 ** keep;
  const step = tops.findIndex((top) => cut <= top);
  if (step === -1) return 500;
  const low = step === 0 ? 0 : tops[step - 1] + 10 ** -keep;
  const [from, to] = STEPS[step];
  return Math.round(((to - from) / (tops[step] - low)) * (cut - low) + from);
}
// The World Health Organization's 2021 guideline values, in µg/m³.
export const WHO = { pm2_5: [15, "24-hour"], pm10: [45, "24-hour"], ozone: [100, "8-hour"], nitrogen_dioxide: [25, "24-hour"], sulphur_dioxide: [40, "24-hour"], carbon_monoxide: [4000, "24-hour"] };
