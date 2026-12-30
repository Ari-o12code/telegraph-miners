import { both, one } from "../forecast/sky.js";

const USUAL = { temp: 2, wetAt: 1, wind: 10 };
const off = (gap, more, less, unit) => (Math.abs(gap) < 0.05 ? "spot on" : `${Math.abs(one(gap))}${unit} too ${gap > 0 ? more : less}`);

// Hold a stated forecast against the day's figures, one line for each figure it gave.
export function judge(claim, record) {
  const seen = { ...record, ...claim.given };
  const { rule } = claim;
  const temp = rule.temp ?? USUAL.temp;
  const wetAt = rule.wetAt ?? USUAL.wetAt;
  const speedOf = (name) => rule[name] ?? rule.wind ?? USUAL.wind;
  const lines = [];
  for (const [name, label] of [["high", "high"], ["low", "low"], ["mean", "mean"]]) {
    if (claim[name] === undefined || !Number.isFinite(seen[name])) continue;
    const gap = one(claim[name]) - one(seen[name]);
    lines.push({ name: label, pass: Math.abs(gap) <= temp + 1e-9, text: `the ${label} was ${both(seen[name])} against ${both(claim[name])} forecast, so the forecast was ${off(gap, "warm", "cold", "°C")}` });
  }
  if (claim.limit && Number.isFinite(seen[claim.limit.name])) {
    const { name, over, at } = claim.limit;
    lines.push({ name, exact: true, pass: over ? seen[name] > at : seen[name] < at, text: `the ${name} was ${both(seen[name])} against a forecast of ${over ? "above" : "below"} ${both(at)}` });
  }
  if (Number.isFinite(seen.rain) && (claim.rain !== undefined || claim.wet !== undefined)) {
    const wet = seen.rain >= wetAt;
    if (claim.rain !== undefined) {
      const gap = claim.rain - seen.rain;
      lines.push({ name: "rain", rain: true, pass: rule.rain === undefined ? claim.rain >= wetAt === wet : Math.abs(gap) <= rule.rain + 1e-9, text: `${one(seen.rain)} mm of rain or snow was recorded against ${one(claim.rain)} mm forecast${Math.abs(gap) < 0.05 ? "" : `, so the forecast was ${Math.abs(one(gap))} mm too ${gap > 0 ? "wet" : "dry"}`}` });
    } else lines.push({ name: "rain", rain: true, pass: claim.wet === wet, text: `${one(seen.rain)} mm of rain or snow was recorded, ${wet ? "a wet day" : "a dry day"} against a ${claim.wet ? "wet" : "dry"} forecast` });
  }
  for (const [name, label] of [["gust", "strongest gust"], ["wind", "strongest wind"]]) {
    if (claim[name] === undefined || !Number.isFinite(seen[name])) continue;
    const gap = claim[name] - seen[name];
    lines.push({ name: label, speed: name, pass: Math.abs(gap) <= speedOf(name) + 1e-9, text: `the ${label} was ${one(seen[name])} km/h against ${one(claim[name])} km/h forecast, so the forecast was ${off(gap, "strong", "weak", " km/h")}` });
  }
  if (lines.length === 0) return null;
  const judged = lines;
  const missed = judged.filter(({ pass }) => !pass).map(({ name }) => name);
  const open = judged.length === 0 || (rule.none && rule.temp === undefined && judged.some(({ exact }) => !exact));
  const parts = [judged.some(({ rain, exact, speed }) => !rain && !exact && !speed) ? `temperatures within ${one(temp)}°C` : null, judged.some(({ rain }) => rain) ? (rule.rain === undefined ? `wet or dry judged at ${one(wetAt)} mm` : `rain within ${one(rule.rain)} mm`) : null, ...["gust", "wind"].filter((name) => judged.some(({ speed }) => speed === name)).map((name) => `${name === "gust" ? "gusts" : "wind"} within ${one(speedOf(name))} km/h`)].filter(Boolean).join(" and ");
  const given = rule.temp !== undefined || rule.wetAt !== undefined || rule.rain !== undefined || rule.wind !== undefined || rule.gust !== undefined;
  return {
    verified: open ? null : missed.length === 0,
    partly: !open && missed.length > 0 && missed.length < judged.length,
    lines: lines.map(({ text }) => text),
    each: open || judged.length < 2 ? null : judged.map(({ name, pass }) => `${name} ${pass ? "pass" : "fail"}`).join(", "),
    rule: open || !parts ? null : `${given ? "The rule was" : "You gave no rule, so I used"} ${parts}`,
  };
}
