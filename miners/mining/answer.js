import { badInput } from "../../lib/errors.js";
import { longDate } from "../../lib/dates.js";
import { heightOn, isLatest, latestHeight, parseHeight } from "./hashprice.js";
import { readQuestion } from "./question.js";

const CLOSE = { sats: 0.01, usd: 0.03 };
const UNIT = { T: ["TH/s", 1e-3], P: ["PH/s", 1], E: ["EH/s", 1e3] };
const round = (value, places) => value.toLocaleString("en-US", { minimumFractionDigits: places, maximumFractionDigits: places });
const sats = (value) => round(value, value >= 1 ? 2 : 4);
const usd = (value) => `$${round(value, value >= 1 ? 2 : 4)}`;
const btc = (value) => `${(value / 1e8).toFixed(8)} BTC`;
const day = (fact) => longDate(fact.block_time.slice(0, 10));

// Which blocks are asked about. The question wins over a height that it doesn't name.
export async function findHeights({ block_height, question }, asked) {
  let given = null;
  if (isLatest(block_height)) return [await latestHeight()];
  try { given = parseHeight(block_height); } catch (error) {
    if (!asked.heights.length && !asked.dates.length && !asked.now) throw error;
  }
  const { heights, dates } = asked;
  if (heights.length > 0) return given !== null && heights.length === 1 && question === undefined ? [given] : heights.slice(0, 2);
  if (given !== null) return [given];
  if (dates.length > 0) {
    const today = new Date().toISOString().slice(0, 10);
    if (dates[0] > today) throw badInput(`${longDate(dates[0])} hasn't come yet.`);
    return Promise.all(dates.slice(0, 2).map(heightOn));
  }
  return [await latestHeight()];
}

const within = (figure, stated, room) => Math.abs(figure / stated - 1) <= room;

function verdict(fact, { stated, limit, subsidyOnly }) {
  if (!stated) return "";
  const full = stated.money === "usd" ? fact.hashprice_usd_per_ph_day : subsidyOnly ? fact.hashprice_without_fees_sats_per_ph_day : fact.hashprice_sats_per_ph_day;
  if (full === null) return "";
  if (limit) {
    const up = !/less|lower|under|below|most/.test(limit);
    return (up ? full > stated.amount : full < stated.amount) ? "Yes. " : "No. ";
  }
  if (within(full, stated.amount, CLOSE[stated.money])) return "Yes. ";
  if (stated.money === "sats" && within(fact.hashprice_without_fees_sats_per_ph_day, stated.amount, CLOSE.sats)) return "Yes, for the block subsidy alone, without fees. ";
  return "No. ";
}

function lead(fact, { unit, subsidyOnly }) {
  const price = subsidyOnly ? fact.hashprice_without_fees_sats_per_ph_day : fact.hashprice_sats_per_ph_day;
  const [name, scale] = UNIT[unit.size];
  const dollars = fact.btc_usd ? (price * fact.btc_usd) / 1e8 : null;
  const own = `${sats(price)} sats per PH/s per day`;
  const extra = dollars === null ? "" : `, or ${usd(dollars)} per PH/s per day at that time's bitcoin price`;
  const main = unit.money === "usd" && dollars !== null ? `${usd(dollars * scale)} per ${name} per day, or ${own}`
    : unit.money === "btc" ? `${btc(price * scale)} per ${name} per day, or ${own}`
    : unit.size === "P" ? `${own}${extra}` : `${sats(price * scale)} sats per ${name} per day, or ${own}`;
  return `Bitcoin's hashprice at block ${fact.block_height} (${day(fact)}) was ${main}${subsidyOnly ? ", without fees" : ""}.`;
}

const makeup = (fact) => `The block paid ${fact.reward_sats.toLocaleString("en-US")} sats, made up of a ${fact.subsidy_sats.toLocaleString("en-US")} sat subsidy and ${fact.fees_sats.toLocaleString("en-US")} sats in fees, at a difficulty of ${round(fact.difficulty, 0)}, which implies a network hashrate of about ${fact.hashrate_eh_s >= 1 ? round(fact.hashrate_eh_s, 2) : Number(fact.hashrate_eh_s.toPrecision(3))} EH/s.`;

function fleet(fact, { power, efficiency, tariff }) {
  const lines = [];
  if (power) {
    const earned = fact.hashprice_sats_per_ph_day * power.size;
    lines.push(`${power.text} would earn ${sats(earned)} sats a day${fact.btc_usd ? ` (${usd((earned * fact.btc_usd) / 1e8)})` : ""}, before costs.`);
  }
  if (efficiency && fact.hashprice_usd_per_ph_day) {
    const kwh = efficiency * 24;
    const even = fact.hashprice_usd_per_ph_day / kwh;
    const cost = tariff === null ? null : kwh * tariff;
    lines.push(`At ${efficiency} J/TH, one PH/s uses ${round(kwh, 0)} kWh a day and breaks even at $${even.toFixed(4)} per kWh.${cost === null ? "" : ` At $${tariff} per kWh the power costs ${usd(cost)} a day, so it ${cost < fact.hashprice_usd_per_ph_day ? "makes" : "loses"} ${usd(Math.abs(fact.hashprice_usd_per_ph_day - cost))} a day per PH/s.`}`);
    if (cost !== null) lines.unshift(cost < fact.hashprice_usd_per_ph_day ? "Yes, mining is profitable." : "No, mining loses money.");
  }
  return lines;
}

function compare([one, two], asked) {
  const field = asked.subsidyOnly ? "hashprice_without_fees_sats_per_ph_day" : "hashprice_sats_per_ph_day";
  const [a, b] = [one[field], two[field]];
  const change = (b / a - 1) * 100;
  const line = (fact) => `${sats(fact[field])} sats per PH/s per day at block ${fact.block_height} (${day(fact)}${fact.hashprice_usd_per_ph_day ? `, ${usd(fact.hashprice_usd_per_ph_day)}` : ""})`;
  return `Bitcoin's hashprice was ${a === b ? "the same at both blocks" : `higher at block ${a > b ? one.block_height : two.block_height}`}: ${line(one)} and ${line(two)}, a change of ${change >= 0 ? "+" : ""}${change.toFixed(2)}% from the first to the second.`;
}

export async function answer(params, load) {
  const asked = readQuestion(params.question ?? params.block_height);
  const heights = await findHeights(params, asked);
  const facts = await Promise.all(heights.map(load));
  const [fact] = facts;
  if (facts.length === 2) return { ...fact, second_block_height: facts[1].block_height, second_hashprice_sats_per_ph_day: facts[1].hashprice_sats_per_ph_day, answer: compare(facts, asked) };
  return { ...fact, answer: [...fleet(fact, asked), `${verdict(fact, asked)}${lead(fact, asked)}`, makeup(fact)].join(" ") };
}
