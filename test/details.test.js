import assert from "node:assert/strict";
import { test } from "node:test";
import { readPeriod } from "../lib/period.js";
import { compare, rangesIn, weighAlert } from "../miners/review/alert.js";
import { heldAt } from "../miners/supply/count.js";

test("reads a stretch that ends on a named day", () => {
  assert.deepEqual(readPeriod("year to 3 November 2026", "2026-12-29"), ["2025-11-03", "2026-11-03"]);
  assert.deepEqual(readPeriod("six months to 2026-07-01", "2026-12-29"), ["2025-12-30", "2026-07-01"]);
  assert.deepEqual(readPeriod("through 1 June 2026", "2026-12-29"), ["2025-06-01", "2026-06-01"]);
  assert.deepEqual(readPeriod("on 3 November 2026", "2026-12-29"), ["2026-11-03", "2026-11-03"]);
});

test("orders versions, test releases first", () => {
  assert.deepEqual([compare("2.11.2", "2.11.3"), compare("10.4", "10.0.1"), compare("2.0.0rc1", "2.0.0"), compare("1.2", "1.2.0")], [-1, 1, -1, 0]);
});

test("reads the affected ranges in words and signs", () => {
  assert.deepEqual(rangesIn(">=3.0.0 <3.4.2"), [{ low: "3.0.0", open: false, high: "3.4.2", inclusive: false }]);
  assert.deepEqual(rangesIn("versions 2.1 to 2.7 are affected"), [{ low: "2.1", high: "2.7", inclusive: true }]);
  assert.deepEqual(rangesIn("4.17.20 and earlier").map(({ high, inclusive }) => [high, inclusive]), [["4.17.20", true]]);
});

test("says whether an alert covers the version in use", () => {
  const found = { kind: "package", verdict: "Insecure", vulnerability_count: 5, source: "OSV.dev", answer: "5. Insecure." };
  const weigh = (version, text) => weighAlert(found, { name: "jinja2", version }, text);
  assert.match(weigh("2.11.2", "Alert on jinja2==2.11.2. Affected: below 2.11.3. True positive?").answer, /^Yes, the alert is valid.*Update to 2\.11\.3/);
  const wrong = weigh("3.1.6", "Snyk flags jinja2==3.1.6. Affected versions are before 3.1.5. Is the finding valid?");
  assert.match(wrong.answer, /^No, the alert is not valid here/);
  assert.equal(wrong.vulnerability_count, 0);
  assert.equal(weigh("2.11.2", "Is jinja2 2.11.2 safe?"), found);
  assert.equal(weigh("2.11.2", "The scanner flagged jinja2 2.11.2. Is it valid?"), found);
});

test("finds the holder that a supply question asks about", () => {
  const token = `0x${"ab".repeat(20)}`;
  assert.deepEqual(heldAt(`How much of ${token} is burned?`, token), ["0x000000000000000000000000000000000000dead", `0x${"0".repeat(40)}`, "0xdead000000000000000042069420694206942069"]);
  assert.deepEqual(heldAt(`What does 0x${"12".repeat(20)} hold of ${token}?`, token), [`0x${"12".repeat(20)}`]);
  assert.deepEqual(heldAt("What is the total supply of UNI?", token), []);
});
