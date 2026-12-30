import assert from "node:assert/strict";
import { test } from "node:test";
import { after, before } from "../miners/arrivals/calendar.js";
import { readRoute } from "../miners/arrivals/route.js";
import { deliveryWindow } from "../miners/arrivals/window.js";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const ask = (carrier, route, question = "") => deliveryWindow({ carrier, route, question }, NOW);

test("arrivals: counts working days over weekends and holidays", () => {
  assert.equal(after("2026-12-23", 2), "2026-12-28");
  assert.equal(before("2027-01-15", 3, true), "2027-01-12");
});

test("arrivals: reads both ends of a route", () => {
  for (const [route, ends] of [["Boston to Miami", ["US", "US"]], ["10001 to 94105", ["US", "US"]], ["Shanghai -> Lagos", ["CN", "NG"]]]) assert.deepEqual(readRoute(route, route).map((end) => end.country), ends);
  assert.equal(readRoute("", "Can a container from Ningbo reach Long Beach in 10 days?")[1].state, "CA");
});

test("arrivals: gives a service's days for the distance", () => {
  const ground = ask("FedEx Ground", "Chicago, IL to Miami, FL");
  assert.deepEqual([ground.carrier, ground.transit_days_min, ground.transit_days_max, ground.is_estimate], ["FedEx", 3, 4, true]);
  assert.equal(ask("UPS Next Day Air", "New York, NY to Dallas, TX").transit_days_max, 1);
  assert.equal(ask("UPS Ground Saver", "Seattle to Orlando").transit_days_max, 7);
  assert.equal(ask("Maersk", "Shanghai to Rotterdam").unit, "days");
});

test("arrivals: works out dates and deadlines", () => {
  assert.match(ask("UPS Ground", "Chicago to Denver", "Latest day I can ship UPS Ground from Chicago to Denver to arrive by 15 January 2027?").answer, /^Ship by Tue 12 Jan 2027/);
  assert.match(ask("FedEx 2Day", "Boston to Seattle", "If I ship FedEx 2Day from Boston to Seattle on Thursday 7 January 2027, will it arrive by Friday 8 January?").answer, /^No\. /);
  assert.match(ask("", "", "Production takes 20 days, ocean freight 30 days and customs 3 days. Total lead time?").answer, /53 days/);
});

test("arrivals: judges a parcel that came, a quoted time and a window", () => {
  const late = ask("", "", "A parcel shipped on 1 December 2026 with a 5 business day promise and was delivered on 9 December 2026. Was it on time?");
  assert.match(late.answer, /^No\. .*1 calendar day late/);
  assert.match(ask("", "", "It shipped on 1 December 2026 with a 5 business day promise and arrived on 7 December 2026. Was it on time?").answer, /^Yes\. /);
  assert.match(ask("FedEx Ground", "Dallas, TX to Phoenix, AZ", "The seller says FedEx Ground from Dallas to Phoenix takes 7 to 10 business days. Is that right?").answer, /^No\. .*slower/);
  assert.match(ask("", "", "Our contract says delivery between 12 and 16 January 2027. The truck arrives on 18 January. Is it inside the window?").answer, /^No\. .*2 days after/);
});

test("arrivals: compares carriers and modes, and asks for what is missing", () => {
  assert.match(ask("", "", "Is UPS Ground or USPS Priority Mail faster from Miami to Boston?").answer, /^USPS Priority Mail is usually faster/);
  assert.match(ask("", "", "Which is quicker from Shenzhen to Hamburg: air, rail or sea?").answer, /^Air is fastest/);
  assert.throws(() => ask("", "", "When is it coming?"), /Name the carrier/);
});

test("arrivals: names of services aren't promises, and one carrier's services compare", () => {
  assert.match(ask("", "", "Sent by UPS 2nd Day Air on Tuesday December 22, 2026. Will it be here before new year's eve?").answer, /^Yes\. .*24 Dec 2026/);
  assert.match(ask("", "", "Is Royal Mail Tracked 48 or Tracked 24 the quicker one?").answer, /^Royal Mail Tracked 24 is faster/);
  assert.match(ask("", "", "A seller says FedEx Ground takes one day from Portland, Oregon to Atlanta. Realistic?").answer, /^No\./);
  assert.match(ask("", "", "It shows out for delivery. Will I get it tonight?").answer, /same day/);
});
