import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { figuresAsked, financials, givenIn, periodIn } from "../miners/financials/answer.js";
import { read, shelve } from "../miners/financials/reports.js";

afterEach(() => mock.restoreAll());
const row = (start, end, val, fy, fp, form, accn) => ({ start, end, val, fy, fp, form, accn, filed: end });

test("accounts: works a ratio out from the figures given", async () => {
  mock.method(globalThis, "fetch", async () => new Response("", { status: 404 }));
  const cases = {
    "A firm has net income of $9 million on revenue of $60 million. Net margin?": /is 15%/,
    "Shares outstanding are 40 million and the share price is $12.50. Market cap?": /\$500 million/,
    "Operating cash flow was $70 million and capital expenditures were $25 million. Free cash flow?": /\$45 million/,
    "Sales rose from $200 million to $242 million over 2 years. What is the CAGR?": /10% a year/,
    "What does working capital mean?": /current assets after current liabilities/,
  };
  for (const [asset, wanted] of Object.entries(cases)) assert.match((await financials({ asset })).answer, wanted, asset);
});

test("accounts: reads what is asked and for when", () => {
  assert.deepEqual(figuresAsked("gross margin and net income of Acme").map(({ key }) => key), ["grossMargin", "net"]);
  assert.deepEqual(periodIn("Q2 of FY24").years, [2024]);
  assert.equal(periodIn("third quarter of 2023").quarter, 3);
  assert.equal(givenIn("earnings per share of $4.10").eps, 4.1);
});

test("accounts: names years as the reports do and works out the last quarter", () => {
  const shelf = shelve([
    row("2023-02-01", "2024-01-31", 100, 2023, "FY", "10-K", "a"), row("2023-02-01", "2023-04-30", 20, 2023, "Q1", "10-Q", "b"), row("2023-05-01", "2023-07-31", 25, 2023, "Q2", "10-Q", "c"),
    row("2023-08-01", "2023-10-31", 25, 2023, "Q3", "10-Q", "d"), row("2024-02-01", "2024-04-30", 40, 2024, "Q1", "10-Q", "e"), row("2023-05-01", "2024-04-30", 120, 2024, "Q1", "10-Q", "e"),
  ], "flow");
  assert.equal(read({ shelf, kind: "flow" }, { year: 2023 }).val, 100);
  assert.equal(read({ shelf, kind: "flow" }, { year: 2023, quarter: 4 }).val, 30);
  assert.equal(read({ shelf, kind: "flow" }, { trailing: true }).val, 120);
  assert.equal(read({ shelf, kind: "flow" }, { year: 2024 }), null);
});
