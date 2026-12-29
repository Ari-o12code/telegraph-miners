// Weather codes from the World Meteorological Organization, in words.
const WORDS = {
  0: "clear sky", 1: "mainly clear", 2: "partly cloudy", 3: "overcast", 45: "fog", 48: "freezing fog",
  51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 56: "light freezing drizzle", 57: "freezing drizzle",
  61: "light rain", 63: "rain", 65: "heavy rain", 66: "light freezing rain", 67: "freezing rain",
  71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains", 80: "light rain showers", 81: "rain showers", 82: "violent rain showers",
  85: "light snow showers", 86: "heavy snow showers", 95: "thunderstorms", 96: "thunderstorms with light hail", 99: "thunderstorms with heavy hail",
};
export const inWords = (code) => WORDS[code] ?? "unknown conditions";
export const inF = (c) => Math.round(c * 1.8 + 32);
export const one = (value) => Math.round(value * 10) / 10;
export const both = (c) => `${one(c)}°C (${inF(c)}°F)`;
