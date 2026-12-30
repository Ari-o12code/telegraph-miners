import assert from "node:assert/strict";
import { test } from "node:test";
import { sayTime, sayTrip, times } from "../miners/driving/clock.js";
import { breaksIn, fromFigures } from "../miners/driving/figures.js";
import { trainTime } from "../miners/driving/rail.js";
import { crow, paced } from "../miners/driving/trip.js";

test("driving: works out trips given in figures", () => {
  assert.equal(fromFigures("240 miles at 60 mph, how long?").duration, 14_400);
  assert.match(fromFigures("I left at 8:15 am, 330 miles at 55 mph with two 15 minute breaks. ETA?").answer, /about 2:45 PM/);
  assert.match(fromFigures("350 km at 100 km/h: when must I leave to be there by 6 pm?").answer, /^Leave by 2:30 PM/);
  assert.match(fromFigures("We drove 150 miles in 2 hours 30 minutes. What was the average speed?").answer, /60 mph/);
  assert.equal(fromFigures("How long from Leeds to York?"), null);
});

test("driving: reads and writes clock times", () => {
  assert.deepEqual(times("Leaving at 7 am from Leeds, when will I be there?").leave, { at: 420, long: false });
  assert.deepEqual(times("I must be there by 17:30").arrive, { at: 1050, long: true });
  assert.equal(sayTime(1500, true), "01:00 the next day");
  assert.equal(sayTime(-30, false), "11:30 PM the day before");
  assert.equal(sayTrip(5400), "1 hour 30 minutes");
});

test("driving: measures straight lines and leaves walking alone", () => {
  assert.ok(Math.abs(crow({ lat: 51.5, lon: -0.12 }, { lat: 48.86, lon: 2.35 }) - 343) < 6);
  assert.equal(paced(3600, 5, "foot"), 3600);
});

test("driving: knows the fastest trains either way round", () => {
  assert.equal(trainTime("Osaka, Japan", "Tokyo, Japan"), 8700);
  assert.equal(trainTime("Leeds, United Kingdom", "Kano, Nigeria"), null);
  assert.equal(breaksIn("with a stop in Monterey for an hour"), 3600);
});
