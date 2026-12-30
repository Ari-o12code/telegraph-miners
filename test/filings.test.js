import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { readPeriod } from "../lib/period.js";
import { nameIn, searchFilings, standing } from "../miners/filings/search.js";
import { pauses } from "../miners/filings/sources.js";
import { json, mockFetch } from "./helpers.js";

const NOW = Date.parse("2026-12-29T12:00:00Z");
beforeEach(() => { pauses.sec = [0, 0]; });
afterEach(() => mock.restoreAll());

const rows = [["8-K", "2026-12-10", "2.02,9.01"], ["4", "2026-12-08", ""], ["10-Q", "2026-10-30", ""], ["8-K", "2026-06-02", "5.02"], ["10-K", "2026-02-01", ""], ["8-K", "2025-03-01", "8.01"]];
const company = { name: "Example Corp", tickers: ["EXM"], filings: { files: [], recent: { form: rows.map(([form]) => form), filingDate: rows.map(([, date]) => date), items: rows.map(([, , items]) => items), accessionNumber: rows.map((_, i) => `0000000001-26-00000${i}`), primaryDocument: rows.map(() => "a.htm") } } };
const registers = (more = {}) => mockFetch({
  "efts.sec.gov": (url) => json(String(url).includes("keysTyped") ? { hits: { hits: /exm|example/i.test(String(url)) ? [{ _id: "77", _source: { entity: "Example Corp (EXM)", tickers: "EXM", rank: 5 } }, { _id: "78", _source: { entity: "Example Partners LP", rank: 9 } }] : [] } } : { hits: { total: { value: 0, relation: "eq" }, hits: [] } }),
  "data.sec.gov": () => json(company),
  "www.federalregister.gov": () => json({ count: 0, results: [] }),
  ...more,
});

test("reads periods in words", () => {
  const read = (text) => readPeriod(text, "2026-12-29")?.join(" ");
  assert.deepEqual(["last 12 months", "Q3 2026", "since June 2026", "November 2026", "2024-2025", "in October", "between 1 March 2026 and 30 April 2026", "this year", "whenever"].map(read), [
    "2025-12-29 2026-12-29", "2026-07-01 2026-09-30", "2026-06-01 2026-12-29", "2026-11-01 2026-11-30", "2024-01-01 2025-12-31", "2026-10-01 2026-10-31", "2026-03-01 2026-04-30", "2026-01-01 2026-12-29", undefined,
  ]);
});

test("finds the name inside a question", () => {
  assert.deepEqual(["Did Tesla file an 8-K in the last 30 days?", "Has Nvidia filed anything with the SEC this week?", "List Apple's 10-Q filings since 2025", "What did Bank of America submit in November 2026?", "Any FDA recalls of infant formula this year?"].map(nameIn), ["Tesla", "Nvidia", "Apple", "Bank of America", "infant formula"]);
});

test("counts a company's filings apart from insider forms", async () => {
  registers();
  const found = await searchFilings({ entity: "Example Corp", period: "last 12 months" }, NOW);
  assert.deepEqual([found.entity, found.filing_count, found.filings.length, found.urls[0]], ["Example Corp", 5, 5, "https://www.sec.gov/Archives/edgar/data/77/000000000126000000/a.htm"]);
  assert.match(found.answer, /^Example Corp \(EXM\) has made 5 filings with the SEC since 2025-12-29\. The newest is 8-K \(current report: financial results\) on 2026-12-10\. 1 of them is an insider share form\. The other 4, newest first: 8-K/);
  assert.match(found.filings.at(-1), /^2026-12-08 .*insider/i);
});

test("narrows to a form or an event and opens with yes or no", async () => {
  registers();
  assert.match((await searchFilings({ entity: "Example", period: "since June 2026", question: "Did EXM file any 8-K since June 2026?" }, NOW)).answer, /^Yes, .* 2 8-K filings/);
  assert.match((await searchFilings({ entity: "Example", period: "last 30 days", question: "Did EXM file a 10-Q in the last 30 days?" }, NOW)).answer, /^No, .* no quarterly report filing/);
  assert.match((await searchFilings({ entity: "Example", period: "2026", question: "Has EXM reported a CEO change in 2026?" }, NOW)).answer, /^Yes, .* 1 filing about a director or officer change/);
});

test("searches the registers when the name is no company", async () => {
  registers({ "www.federalregister.gov": () => json({ count: 2, results: [{ title: "Limits on PFAS", html_url: "https://www.federalregister.gov/documents/1", publication_date: "2026-12-01", type: "Rule", agency_names: ["Environmental Protection Agency"] }] }) });
  const found = await searchFilings({ entity: "PFAS drinking water", period: "2026" }, NOW);
  assert.equal(found.filing_count, 2);
  assert.match(found.answer, /^2 Federal Register documents mention PFAS drinking water since 2026-01-01\. Newest first: Rule from Environmental Protection Agency: Limits on PFAS, 2026-12-01\.$/);
});

test("says when nothing was filed, and refuses when no register answers", async () => {
  registers();
  assert.match((await searchFilings({ entity: "Nosuchthing" }, NOW)).answer, /^No filing mentions Nosuchthing/);
  mockFetch({ "efts.sec.gov": () => new Response("", { status: 503 }), "www.federalregister.gov": () => new Response("", { status: 503 }) });
  await assert.rejects(searchFilings({ entity: "Another name" }, NOW), { status: 503 });
});

test("tells whether a company is up to date with its periodic reports", () => {
  const filed = (form, covers, date) => ({ form, covers, date });
  const history = [filed("10-K", "2025-12-31", "2026-02-20"), filed("10-Q", "2026-03-31", "2026-05-01"), filed("10-Q", "2026-06-30", "2026-08-01"), filed("10-Q", "2026-09-30", "2026-11-02"), filed("8-K", "2026-12-01", "2026-12-01")];
  const good = standing(history, "2026-12-29");
  assert.deepEqual([good.current, good.newest.covers, good.kind, good.due], [true, "2026-09-30", "10-K", "2027-03-30"]);
  assert.equal(standing(history.slice(0, 2), "2026-12-29").current, false);
  assert.equal(standing(history.slice(0, 2), "2026-06-15").current, true);
  assert.equal(standing([filed("8-K", "", "2026-12-01")], "2026-12-29"), null);
  assert.equal(standing([filed("20-F", "2025-12-31", "2026-03-30")], "2026-12-29").current, true);
});

test("answers for each kind of filing asked for, with accession numbers and links", async () => {
  registers();
  const several = await searchFilings({ entity: "Example", period: "last 12 months", question: "List EXM's 10-K, 10-Q and 8-K filings with accession numbers." }, NOW);
  assert.match(several.answer, /^Example Corp \(EXM\) has made 4 such filings .*: 1 10-K, 1 10-Q, and 2 8-K\. The latest 10-K is the annual report filed on 2026-02-01, accession number 0000000001-26-000004, https:\/\/www\.sec\.gov\S+\. The latest 10-Q .* Earlier: 2026-06-02 \(0000000001-26-000003\)\./);
  assert.equal(several.accession_numbers.length, 4);
  mock.restoreAll();
  registers();
  assert.match((await searchFilings({ entity: "Example", period: "2026", question: "What is the newest 10-Q from EXM and its link?" }, NOW)).answer, /^The latest 10-Q was filed on 2026-10-30: .*accession number 0000000001-26-000002, https/);
});
