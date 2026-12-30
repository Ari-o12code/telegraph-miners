import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { convert, readAmount, readRequest, verdict } from "../miners/convert/convert.js";
import service from "../miners/convert/index.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());
const TODAY = "2026-12-29";
const read = (from_currency, to_currency, amount, question) => { const { from, to, amount: value, day } = readRequest({ from_currency, to_currency, amount, question }, TODAY); return [from, to, value, day]; };

test("reads amounts however they are written", () => {
  const cases = { "1,500.50": 1500.5, "12.000,50": 12000.5, "2.5k": 2500, "5 lakh": 500_000, "one hundred": 100, "3 million": 3_000_000, "100 dollars": 100, ".5": 0.5, "1 234,56": 1234.56, "0": 0 };
  for (const [text, value] of Object.entries(cases)) assert.equal(readAmount(text), value, text);
  assert.equal(readAmount("some"), null);
});

test("reads the request from the fields, then from the question", () => {
  assert.deepEqual(read("US dollars", "Japanese yen", "250"), ["USD", "JPY", 250, null]);
  assert.deepEqual(read("100 USD", "EUR"), ["USD", "EUR", 100, null]);
  assert.deepEqual(read("USD", "EUR", "1", "What is 250 US dollars in euros?"), ["USD", "EUR", 250, null]);
  assert.deepEqual(read("GBP", "JPY", "75", "How much was £75 in yen on 14 June 2024?"), ["GBP", "JPY", 75, "2024-06-14"]);
  assert.deepEqual(read("USD", "EUR", "100", "At last Friday's rate, convert $100 to euros"), ["USD", "EUR", 100, "2026-12-25"]);
  const question = "How many naira do I get for 40 dollars?";
  assert.deepEqual(read(question, "unknown", undefined, question), ["USD", "NGN", 40, null]);
  for (const bad of [["USD", "XYZ"], ["USD", "EUR", "-5"], ["USD", "EUR", "lots"], ["hello", "EUR"]]) assert.throws(() => read(...bad), bad.join());
});

const spot = async () => ({ rates: new Map([["EUR", 0.9], ["JPY", 150], ["BTC", 0.00001]]), at: "2026-12-29T10:00:00.000Z" });
const daily = (rate) => async () => new Map([["EUR", { rate, day: "2026-12-28" }], ["JPY", { rate: 149, day: "2026-12-28" }]]);
test("converts at the live rate, and at the central bank rate when the two are far apart", async () => {
  const good = await convert({ from_currency: "EUR", to_currency: "JPY", amount: "9" }, { spot, daily: daily(0.9), today: TODAY });
  assert.deepEqual([good.converted_amount, good.rate, good.source], [1500, 166.66667, "Coinbase spot rates"]);
  assert.match(good.answer, /The central banks' daily rate for .* gives [\d,.]+ JPY\.$/);
  const apart = await convert({ from_currency: "USD", to_currency: "EUR", amount: "100" }, { spot, daily: daily(0.7), today: TODAY });
  assert.deepEqual([apart.converted_amount, apart.as_of], [70, "2026-12-28"]);
  const past = await convert({ from_currency: "USD", to_currency: "EUR", amount: "100", question: "Convert 100 USD to EUR at the rate on 2026-12-24" }, { spot, daily: daily(0.8), today: TODAY });
  assert.equal(past.converted_amount, 80);
  const down = async () => { throw Object.assign(new Error("down"), { status: 503 }); };
  assert.equal((await convert({ from_currency: "USD", to_currency: "EUR", amount: "10" }, { spot: down, daily: daily(0.9), today: TODAY })).converted_amount, 9);
  await assert.rejects(convert({ from_currency: "USD", to_currency: "EUR" }, { spot: down, daily: down, today: TODAY }), { status: 503 });
});

test("answers yes or no first when the question sets a limit", () => {
  assert.equal(verdict("Is 1000 USD more than 850 EUR?", "EUR", 900), "Yes. ");
  assert.equal(verdict("Is 100 USD worth at least 160,000 won?", "KRW", 150_000), "No. ");
  assert.equal(verdict("Is 1000 USD under €950?", "EUR", 900), "Yes. ");
  assert.equal(verdict("What is over 100 USD in euros?", "EUR", 90), "");
});

test("answers over HTTP", async () => {
  mockFetch({ "api.coinbase.com": () => json({ data: { currency: "USD", rates: { EUR: "0.9" } } }), "api.frankfurter.dev": () => json([{ base: "USD", quote: "EUR", rate: 0.9, date: "2026-12-28" }]) });
  const { status, body } = await call(service, get("/v1/convert?from_currency=USD&to_currency=EUR&amount=100"));
  assert.deepEqual([status, body.converted_amount], [200, 90]);
  assert.match(body.answer, /^100 USD is 90 EUR at /);
});
