import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import service from "../miners/changes/index.js";
import { patchFromText, regressionFromText } from "../miners/changes/results.js";
import { call, get, json, mockFetch } from "./helpers.js";

afterEach(() => mock.restoreAll());

test("a patch verdict follows the results in the question", () => {
  const cases = {
    "Sandbox check for acme/gate: `pytest tests/test_pad.py` exited 1 reporting `RuntimeError shape`.": false,
    "`cargo test --test flow` ran window_underflow -> exit=0 (0 failed). Patch verdict?": true,
    "`go test ./meta` stopped with rc=0, `PASS 0.05s`.": true,
    "Suite finished with exit code 2.": false,
    "npm run build returned status 0 and 14 tests passed": true,
    "exit 0 but 2 failed, 30 passed": false,
    "ctest: 100% tests passed": true,
    "Failures: 0, passed: 12": true,
    "failed: 3": false,
    "All 40 tests pass.": true,
    "Asked whether acme/gate cleared TestTail: `go test ./wal` exited 0 reporting `ok`.": true,
    "BUILD SUCCESSFUL in 3s": true,
    "The build failed.": false,
    "Tests:       1 failed, 24 passed, 25 total": false,
  };
  for (const [text, passed] of Object.entries(cases)) {
    const result = patchFromText(text);
    assert.equal(result?.passed, passed, text);
    assert.equal(result.conclusion, passed ? "success" : "failure", text);
    assert.match(result.answer, /ran nothing/);
  }
});

test("a request is not read as a result", () => {
  for (const text of [
    "Apply this patch, run the build and report whether it exits 0 with no regressions.",
    "Does this patch build?",
    "Has the build passed?",
    "Tell me which tests failed.",
    "Find out why the pipeline failed.",
    "The run should exit with code 0.",
    "Check if all tests pass.",
    "Run the suite against build 4412 and tell me what broke since the last green run.",
    "The page returned 404 for 3 users.",
  ]) {
    assert.equal(patchFromText(text), null, text);
    assert.equal(regressionFromText(text), null, text);
  }
});

test("a regression needs a pass before and a failure after", () => {
  const verdict = (text) => regressionFromText(text)?.verdict;
  const named = regressionFromText("Before: test_login pass, test_cart pass. After: test_login pass, test_cart fail.");
  assert.deepEqual([named.verdict, named.regression_found, named.failing_tests], ["fail", true, ["test_cart"]]);
  assert.equal(verdict("Baseline: test_a fail, test_b pass. Now: test_a fail, test_b pass."), "pass");
  assert.equal(verdict("Baseline 120 passed, 0 failed. Current 118 passed, 2 failed."), "fail");
  assert.equal(verdict("Baseline 118 passed, 2 failed. After the change 120 passed, 0 failed."), "pass");
  assert.equal(verdict("Before: 10 passed, 3 failed. After: 9 passed, 4 failed."), "fail");
  assert.equal(verdict("Before: 10 passed, 3 failed. After: 10 passed, 3 failed."), "inconclusive");
  assert.equal(verdict("Before: 10 passed, 0 failed. After: 10 passed, 2 failed."), "inconclusive");
  assert.equal(verdict("Now: 9 passed, 1 failed. Previous run: 10 passed, 0 failed."), "fail");
  assert.equal(verdict("Before: test_a pass. After: test_a pass, test_new fail; 1 passed, 1 failed."), "inconclusive");
  assert.equal(verdict("Suite exit=0 (12 passed)"), "pass");
  assert.equal(verdict("Suite exited 1 (KeyError)"), "inconclusive");
});

test("reading results stays fast on hostile input", () => {
  for (const nasty of ["exit ".repeat(400), "a.b-c ".repeat(330), "1 ".repeat(1000), "passed ".repeat(280), "if ".repeat(660), "A".repeat(2000)]) {
    const start = performance.now();
    patchFromText(nasty);
    regressionFromText(`before ${nasty.slice(0, 900)} after ${nasty.slice(0, 900)}`);
    assert.ok(performance.now() - start < 60, `${nasty.slice(0, 8)} ${performance.now() - start}`);
  }
});

test("GitHub's record wins, and results in the question fill in when it has none", async () => {
  const sha = "a".repeat(40);
  mockFetch({
    "api.github.com": (url) =>
      url.pathname.startsWith("/repos/o/gone") ? json({}, 404)
      : url.pathname.startsWith("/repos/o/down") ? json({}, 403)
      : /check-runs$/.test(url.pathname) ? json({ total_count: 1, check_runs: [{ name: "test", status: "completed", conclusion: "failure" }] })
      : /status$/.test(url.pathname) ? json({ total_count: 0, statuses: [] })
      : json({ private: false, full_name: "o/real", sha, parents: [] }),
  });
  const ask = async (text) => (await call(service, get(`/v1/patch?patch=${encodeURIComponent(text)}`)));
  assert.equal((await ask(`o/real@${sha} exit code 0`)).body.passed, false);
  assert.equal((await ask(`o/gone@${sha} exit code 0`)).body.pipeline, "results written in the question");
  assert.equal((await ask(`o/down@${sha} exit code 0`)).body.passed, true);
  assert.equal((await ask(`o/gone@${sha}`)).body.verdict ?? "inconclusive", "inconclusive");
  const limited = await ask(`o/down@${sha}`);
  assert.deepEqual([limited.status, /limiting calls/.test(limited.body.error)], [503, true]);
  assert.equal((await ask("hello")).body.code, "bad_input");
  assert.equal((await call(service, get("/v1/patch"))).status, 400);
});

test("compares two versions by status, timing, shape and test counts", () => {
  const read = (text) => regressionFromText(text);
  const same = read("Baseline: /ping returned 204 (p99 42ms). Candidate: 204 (p99 45ms), payload identical, 112/112 integration tests pass.");
  assert.deepEqual([same.verdict, same.regression_found], ["pass", false]);
  assert.match(same.answer, /still 204; p99 went from 42 ms to 45 ms.*payload is unchanged; and all 112 tests pass/);
  assert.equal(read("Baseline: GET /orders returned 200. Candidate: 500 Internal Server Error, 40/58 contract tests pass.").verdict, "fail");
  assert.match(read("Checkout p95 was 210ms on 4.1.0; build 4.2.0 answers in 420ms with 90/90 smoke tests passing.").answer, /^Yes\. .*100% rise/);
  assert.equal(read("Before: returned 200 with id and total. After: returned 200 but missing the total field, 30/31 tests pass.").verdict, "fail");
  assert.equal(patchFromText("Merged build: 58/60 tests pass").passed, false);
});
