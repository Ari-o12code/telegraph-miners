import { unavailable } from "../../lib/errors.js";
import { matchRate } from "./match.js";
import { SOURCES } from "./sources.js";

const DAY = 86_400_000;

const TITLES = {
  prime: ["h15", "The US bank prime loan rate"],
  discount: ["h15", "The Fed's discount window primary credit rate"],
  pmms30: ["pmms", "Freddie Mac's average 30-year fixed mortgage rate"],
  pmms15: ["pmms", "Freddie Mac's average 15-year fixed mortgage rate"],
  sofr: ["nyfed", "SOFR"],
  sofr_30d: ["nyfed", "The 30-day average SOFR"],
  sofr_90d: ["nyfed", "The 90-day average SOFR"],
  sofr_180d: ["nyfed", "The 180-day average SOFR"],
  effr: ["nyfed", "The effective federal funds rate"],
  target_upper: ["nyfed", "The upper limit of the fed funds target range"],
  target_lower: ["nyfed", "The lower limit of the fed funds target range"],
  obfr: ["nyfed", "The overnight bank funding rate"],
  tgcr: ["nyfed", "The tri-party general collateral rate"],
  bgcr: ["nyfed", "The broad general collateral rate"],
};

function titleOf(series) {
  if (TITLES[series]) return TITLES[series];
  const [kind, tenor] = series.split("_");
  return ["h15", `The ${tenor} ${kind === "tips" ? "inflation-indexed " : ""}US Treasury constant maturity yield`];
}

const niceDate = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export async function quote(input, loadSource, now = Date.now()) {
  const { series } = matchRate(input);
  const [sourceKey, title] = titleOf(series);
  const source = SOURCES[sourceKey];
  const found = (await loadSource(sourceKey))[series];
  if (!found) throw unavailable(`${source.name} has no current value for that rate.`);
  if (now - Date.parse(found.date) > source.maxAgeDays * DAY) {
    throw unavailable(`The newest value I can get from ${source.name} is from ${niceDate(found.date)}, which is too old to call current.`);
  }
  const shown = found.value.toFixed(Math.max(2, (String(found.value).split(".")[1] ?? "").length));
  return {
    rate_pct: found.value,
    unit: "percent",
    series,
    as_of: found.date,
    source: source.name,
    answer: `${shown}%. ${title} was ${shown}% as of ${niceDate(found.date)}, from ${source.name}.`,
  };
}
