import assert from "node:assert/strict";
import { test } from "node:test";
import { regressionFromText } from "../miners/changes/results.js";
import { faultIn, fit, isStatistics, pointsIn, workedOut } from "../miners/changes/stats.js";
import { coverage } from "../miners/reserves/figures.js";

test("tells statistical regression from a broken build", () => {
  assert.equal(isStatistics("An OLS model of rent on floor area has a slope of 12."), true);
  assert.equal(isStatistics("Commit abc1234 broke the regression test suite, 3 failed"), false);
});

test("fits a line and checks the figures claimed for it", () => {
  assert.deepEqual(pointsIn("x = 1, 2, 3 and y = 2, 4, 6"), [[1, 2], [2, 4], [3, 6]]);
  const { slope, intercept, r2 } = fit([[0, 1], [1, 3], [2, 5]]);
  assert.deepEqual([slope, intercept, r2], [2, 1, 1]);
  assert.equal(fit([[1, 1], [1, 2], [1, 3]]), null);
  assert.match(workedOut("Points (1, 3), (2, 5), (3, 7). The slope is 2.").answer, /^Yes, the slope of 2 is right/);
  assert.match(workedOut("Points (1, 3), (2, 5), (3, 7). The slope is 4.").answer, /^No, the slope is 2, not 4/);
  assert.match(workedOut("A coefficient of 0.5 with a standard error of 0.4").answer, /^t = 0\.5 \/ 0\.4 = 1\.25, so the coefficient is not significant/);
});

test("names common faults in a model", () => {
  assert.match(faultIn("Features are standardised on the whole table before the split for a ridge regression").answer, /data leakage/);
  assert.match(faultIn("The predictors are highly correlated predictors in this OLS model").answer, /multicollinearity/);
  assert.equal(faultIn("What is the weather?"), null);
});

test("judges one figure measured before and after", () => {
  const verdict = (text) => regressionFromText(text)?.verdict;
  assert.equal(verdict("Memory use rose from 200 MB to 310 MB"), "fail");
  assert.equal(verdict("Coverage went from 81% to 81.5%"), "pass");
  assert.equal(verdict("Startup time went from 2 s to 2.1 s against a budget of 3%"), "fail");
  assert.equal(verdict("Latency went from 2 s to 900 ms"), "pass");
  assert.equal(verdict("GET /items returned 200 before. After the upgrade it returns 502."), "fail");
  assert.equal(verdict("test_a was failing on main and still fails here"), "pass");
});

test("works out coverage from a reserve report", () => {
  const found = coverage("NAIUSD", "Reserves of 80 million USD cash and 45 million USD in bills back 130 million tokens outstanding. Is that enough for the 95% minimum?");
  assert.deepEqual([found.coverage_pct, found.meets_minimum, found.attested_reserve], [96.1538, true, 125_000_000]);
  const less = coverage("NAIUSD", "Cash and bills total $318.5 million. It owes $32.5 million on unsettled trades. 300 million tokens in circulation at $1 each. Is it fully backed?");
  assert.match(less.answer, /^95\.33% of the circulating supply is covered, which is not enough: full backing needs 100%\./);
  for (const text of ["Is USDC fully backed?", "Reserves of 80 million at a 20% haircut back 70 million tokens. What is the coverage after it?"]) assert.equal(coverage("USDC", text), null);
});
