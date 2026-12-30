import assert from "node:assert/strict";
import { test } from "node:test";
import { composite, hourly, nowcast } from "../miners/air/given.js";
import { hoursIn } from "../miners/air/detail.js";
import { placesIn } from "../miners/power/places.js";
import { wants } from "../miners/power/spans.js";
import { fromFigures } from "../miners/sla/sums.js";
import { reconcile } from "../miners/state/figures.js";
import { handed, pins } from "../miners/state/heights.js";
import { calledFunctions } from "../miners/state/pinned.js";

test("kinds: air figures that come with the question", () => {
  const mix = composite("PM2.5 42 µg/m³, PM10 88 µg/m³ and O3 97 µg/m³. What is the overall AQI?");
  assert.deepEqual([mix.aqi, mix.dominant_pollutant], [117, "PM2.5"]);
  assert.equal(composite("PM2.5: 95, PM10: 180, NO2: 45. Calculate the Indian NAQI.").category, "Poor");
  const two = hourly("City A hourly PM2.5: 12 14 15 18 22 25. City B hourly PM2.5: 30 32 35 38 41 44. Which is worse?");
  assert.match(two.answer, /^City B has the worse air/);
  assert.ok(Math.abs(nowcast([10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10], "pm2_5") - 10) < 1e-9);
  assert.deepEqual(hoursIn("NO2 at 8 am, 14:00 and noon").hours, [8, 14, 12]);
});

test("kinds: service agreements counted in orders, tickets and clock times", () => {
  const ask = (text) => { const { compliant, answer } = fromFigures(text); return [compliant, answer]; };
  assert.match(ask("640 deliveries, 21 late, 9 incomplete, 4 both. The contract asks for 95% on time in full. Was it met?")[1], /^Yes, .*95\.94%/);
  assert.equal(ask("240 tickets last month, 19 breached the first response SLA. Target is 92%.")[0], true);
  assert.equal(ask("P1 incident opened 09:10 and first response at 09:42. SLA for P1 is 30 minutes. Was it breached?")[0], false);
  assert.match(ask("Vendor A had 99.97% uptime and vendor B 99.92%, both promise 99.95%. Which one met the SLA?")[1], /^Vendor A/);
  assert.equal(ask("Maintenance took 60 minutes and an outage 20 minutes in a 31-day month. Maintenance is excluded. SLA 99.95%. Met?")[0], true);
});

test("kinds: blocks, functions and figures on two chains", () => {
  assert.deepEqual(pins("Is Ethereum block 21,500,000 older than OP Mainnet block 130000000?", ["ethereum", "optimism"]), { ethereum: 21500000, optimism: 130000000 });
  assert.deepEqual(pins("Compare block 9000000 on Base with block 180,000,000 on Arbitrum", ["base", "arbitrum"]), { base: 9000000, arbitrum: 180000000 });
  assert.equal(handed("Ethereum [#25000100, timestamp 1790000011, base fee 0.8 gwei] vs Base [#40000000]", ["ethereum", "base"]).ethereum.baseFee, 800000000);
  assert.deepEqual(calledFunctions("Does owner() match, and what is decimals()?").map(({ name }) => name), ["owner", "decimals"]);
  assert.equal(reconcile("The bridge locked 1,250,000 USDC on Ethereum but 1,249,300 USDC was minted on Arbitrum.", ["ethereum", "arbitrum"]).consistent, false);
});

test("kinds: power questions on a day, its peak or two zones", () => {
  const places = placesIn("Compare NP15 and SP15 average prices");
  assert.deepEqual(places.map(({ id }) => id), ["TH_NP15_GEN-APND", "TH_SP15_GEN-APND"]);
  assert.deepEqual(["the on-peak average", "the off-peak average", "the cheapest hour", "the daily average", "the price at 5 pm"].map((text) => wants(text, [{ market: "NYISO" }])), ["peak", "off", "edge", "day", null]);
  assert.equal(wants("the 18:15 to 18:30 quarter-hour", [{ market: "EPEX" }]), "quarter");
});
