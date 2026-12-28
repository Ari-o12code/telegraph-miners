import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { loadRates, parseCurrency, rateNow } from "../miners/currency/fx.js";
import service from "../miners/currency/index.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const feeds = (spot, daily) => mockFetch({
  "api.coinbase.com": () => (spot ? json({ data: { currency: "USD", rates: spot } }) : json({}, 500)),
  "api.frankfurter.dev": () => (daily ? json({ base: "USD", date: "2026-12-28", rates: daily }) : json({}, 500)),
});

test("reads currencies by code or name", () => {
  const cases = { EUR: "EUR", eur: "EUR", "USD/EUR": "EUR", "usd to cad": "CAD", euro: "EUR", "Swedish krona": "SEK", naira: "NGN" };
  for (const [text, code] of Object.entries(cases)) assert.equal(parseCurrency(text), code, text);
  for (const text of ["money", "E", "€", "EURO DOLLARS"]) assert.throws(() => parseCurrency(text), { status: 400 }, text);
});

test("gives the spot rate, checked against the daily one", async () => {
  feeds({ EUR: "0.93724928", NGN: "1394.97", BTC: "0.00002" }, { EUR: 0.9385 });
  const euro = await rateNow({ currency: "EUR" });
  assert.deepEqual([euro.rate, euro.daily_reference, euro.source], [0.93724928, 0.9385, "Coinbase"]);
  assert.equal((await rateNow({ currency: "NGN" })).daily_reference, null);
  await assert.rejects(rateNow({ currency: "BTC" }), { status: 422 });
  await assert.rejects(rateNow({ currency: "USD" }), { status: 400 });
  await assert.rejects(rateNow({ currency: "SEK" }), { status: 503 });
});

test("refuses a spot rate far from the daily one, and falls back when spot is down", async () => {
  feeds({ EUR: "1.2" }, { EUR: 0.93 });
  await assert.rejects(rateNow({ currency: "EUR" }), { status: 503 });
  mock.restoreAll();
  feeds(null, { EUR: 0.93 });
  const daily = await rateNow({ currency: "EUR" });
  assert.deepEqual([daily.rate, daily.as_of], [0.93, "2026-12-28"]);
  assert.match(daily.answer, /daily rate for 2026-12-28/);
  mock.restoreAll();
  feeds(null, null);
  await assert.rejects(loadRates(), { status: 503 });
});

test("answers over HTTP", async () => {
  feeds({ CAD: "1.4358" }, { CAD: 1.43 });
  assert.equal((await call(service, get("/v1/fx?currency=CAD"))).body.rate, 1.4358);
});
