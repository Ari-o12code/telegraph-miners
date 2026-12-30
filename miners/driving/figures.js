import { lengths } from "../../lib/duration.js";
import { sayTime, sayTrip, times } from "./clock.js";

const KM = 1.609344;
const number = (text) => Number(text.replaceAll(",", ""));
const toKm = (value, unit) => (/^(?:mi|mile|mph)/i.test(unit) ? value * KM : /^(?:nm|nautical|knots?|kn)/i.test(unit) ? value * 1.852 : /^m(?:et|$)/i.test(unit) ? value / 1000 : value);

export const speedIn = (text) => { const match = text.match(/(\d[\d,]*(?:\.\d+)?)\s*(mph|miles (?:per|an|a) hour|mi\/h|km\/?h|kph|kmh|kilomet(?:er|re)s (?:per|an|a) hour|knots?)\b/i); return match ? { kmh: toKm(number(match[1]), match[2]), said: `${match[1]} ${/^(?:mph|miles|mi)/i.test(match[2]) ? "mph" : /^kn/i.test(match[2]) ? "knots" : "km/h"}` } : null; };
export const distancesIn = (text) => [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)[ -]*(miles?|mi|km|kilomet(?:er|re)s?|nautical miles?|nm)\b(?!\s*(?:per|an|a) hour|\/h|h\b)/gi)].map((match) => ({ km: toKm(number(match[1]), match[2]), said: `${match[1]} ${/^(?:miles?|mi)$/i.test(match[2]) ? "miles" : /^n/i.test(match[2]) ? "nautical miles" : "km"}` }));
// Stops that a trip makes: "two 15 minute breaks", "a 30-minute stop".
export function breaksIn(text, moving = 0) {
  let total = 0;
  // "45 minutes every 4.5 hours": no stop is needed at the very end.
  const every = text.match(/\b(\d+)[- ]*min(?:ute)?s?\b[^.?!]{0,30}?\b(?:every|after(?: each| every)?|per)\s+(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/i) ?? text.match(/\b(?:every|after(?: each| every)?)\s+(?<gap>\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b[^.?!]{0,40}?\b(?<stop>\d+)[- ]*min/i);
  if (every && moving) return Math.max(0, Math.ceil(moving / 3600 / Number(every.groups?.gap ?? every[2]) - 0.001) - 1) * Number(every.groups?.stop ?? every[1]) * 60;
  for (const match of text.matchAll(/\b(?:(a|an|one|two|three|four|\d)\s+)?(\d+(?:\.\d+)?|half an|an|one)[- ]*(min(?:ute)?s?|hours?|hrs?)[- ](?:[a-z]+ ){0,2}?(?:breaks?|stops?|rests?|delays?|layover|lunch|detour)\b/gi)) {
    const count = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 }[match[1]?.toLowerCase()] ?? (match[1] ? Number(match[1]) : 1);
    const each = /half/i.test(match[2]) ? 0.5 : Number(match[2]) || 1;
    total += count * each * (/^h/i.test(match[3]) ? 3600 : 60);
  }
  for (const match of text.matchAll(/\b(?:breaks?|stop(?:s|ping)?|rests?|delays?|pause)\s+(?:(?:of|for|lasting)\s+)?(?:about\s+)?(\d+)\s*(min(?:ute)?s?|hours?|hrs?)\b/gi)) total += Number(match[1]) * (/^h/i.test(match[2]) ? 3600 : 60);
  for (const match of text.matchAll(/\bstop\w*\b[^.?!]{0,40}?\bfor (?:about )?(an?|half an|\d+)[- ]*(hours?|hrs?|min(?:ute)?s?)\b/gi)) if (!total) total += (/half/i.test(match[1]) ? 0.5 : Number(match[1]) || 1) * (/^h/i.test(match[2]) ? 3600 : 60);
  return total;
}

// A trip given in figures: a distance and a speed, or a distance and a time.
export function fromFigures(text) {
  const [distance] = distancesIn(text);
  if (!distance) return null;
  const speed = speedIn(text);
  const rest = breaksIn(text, speed ? (distance.km / speed.kmh) * 3600 : 0);
  if (speed) {
    const legs = distancesIn(text);
    const speeds = [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(mph|km\/?h|kph|kmh)\b/gi)].map((match) => ({ kmh: toKm(number(match[1]), match[2]), said: `${match[1]} ${/^m/i.test(match[2]) ? "mph" : "km/h"}` }));
    const paired = legs.length > 1 && speeds.length === legs.length;
    const seconds = (paired ? legs.reduce((sum, leg, at) => sum + (leg.km / speeds[at].kmh) * 3600, 0) : (distance.km / speed.kmh) * 3600) + rest;
    const { leave, arrive } = times(text);
    const eta = leave ? sayTime(leave.at + seconds / 60, leave.long) : null;
    const how = paired ? legs.map((leg, at) => `${leg.said} at ${speeds[at].said} is ${sayTrip((leg.km / speeds[at].kmh) * 3600)}`).join(", and ") : `${distance.said} at ${speed.said} is ${sayTrip((distance.km / speed.kmh) * 3600)}`;
    const sum = `${how}${rest ? `, plus ${sayTrip(rest)} of stops` : ""}`;
    const due = leave && arrive ? (leave.at + seconds / 60 <= arrive.at + (arrive.at < leave.at ? 1440 : 0)) : null;
    const lead = due === null || !/\?/.test(text) || /^\W*(?:when|what|how)\b/i.test(text) ? "" : due ? "Yes. " : "No. ";
    return { duration: Math.round(seconds), distance_km: Math.round(legs.slice(0, paired ? undefined : 1).reduce((total, leg) => total + leg.km, 0) * 10) / 10, answer: `${lead}${eta ? `The arrival time is about ${eta}: ${sum}, so the trip takes ${sayTrip(seconds)} from ${sayTime(leave.at, leave.long)}.` : arrive ? `Leave by ${sayTime(arrive.at - seconds / 60, arrive.long)}: ${sum}, ${rest ? `${sayTrip(seconds)} in all, ` : ""}to be there at ${sayTime(arrive.at, arrive.long)}.` : `It takes ${sayTrip(seconds)}: ${sum}.`} That is at a steady speed, so add time for traffic and slower roads.` };
  }
  const [time] = lengths(text);
  if (time && /\b(?:average|mean|what|which)\b[^?]*\bspeed\b|\bhow fast\b/i.test(text)) {
    const kmh = distance.km / (time.seconds / 3600);
    return { duration: time.seconds, distance_km: Math.round(distance.km * 10) / 10, answer: `The average speed is ${Math.round(kmh)} km/h, or ${Math.round(kmh / KM)} mph: ${distance.said} in ${sayTrip(time.seconds)}.` };
  }
  return null;
}
