import { MODEL_NAME, ask, clean } from "../../lib/model.js";

const NOTE = `Judged by a language model (${MODEL_NAME}) from what you sent. Nothing was run.`;
const names = (list) => (Array.isArray(list) ? list : []).filter((name) => typeof name === "string").map((name) => clean(name, 120)).filter(Boolean).slice(0, 20);

const REGRESSION = `You decide whether a change caused a regression: something that worked before the change and is broken or clearly worse after it.
Judge only from the facts given: test results before and after, logs, metrics, code, or a description of the change.
- A test that failed before and still fails is not a regression. A new test that fails is not a regression unless it covers behaviour that worked before. Skipped or flaky tests alone are not proof.
- Fewer total tests, removed tests or a slower or less accurate result can be a regression when the text shows the earlier level was better and the loss is real. A change of a few percent in a timing or a score is noise unless the text says it matters.
- If a described code or configuration change would break behaviour that callers relied on, that is a regression.
- When the facts do not show how it behaved before, or can't settle it, the verdict is "inconclusive". Never invent results.
Fields: "verdict": "fail" when a regression is found, "pass" when none is, or "inconclusive". "failing_tests": names of what regressed, or []. "reason": one or two plain sentences with the deciding facts and numbers.`;

const PATCH = `You decide whether a code patch passes: whether its build, tests or stated goal succeed.
- If the text gives build, CI or test results, those decide. One quoted line is enough: a compiler error means the build failed, and "exited with code 1" means failure. Any failed required check, non-zero exit code or failed test means failure. Cancelled, skipped, pending and timed-out runs are not passes.
- If the text gives a diff or code and no results, read it closely: does it apply, parse and do what is asked without breaking something? Say it was read and not run.
- When the facts can't settle it, use "unknown". Never invent results, commits or links.
Fields: "conclusion": one of "success", "failure", "cancelled", "skipped", "neutral", "timed_out", "pending", "unknown". "failing_checks": names of what failed, or []. "reason": one or two plain sentences with the deciding facts.`;

const withLookup = (text, lookup) => (lookup ? `${text}\n\n[Looked up for you: ${lookup}]` : text);

export function judgeRegression(ai, text, lookup) {
  return ask(ai, REGRESSION, withLookup(text, lookup), ({ verdict, failing_tests, reason }) => {
    const summary = clean(reason, 600);
    if (!["pass", "fail", "inconclusive"].includes(verdict) || !summary) return null;
    return {
      regression_found: { pass: false, fail: true, inconclusive: null }[verdict], verdict, failing_tests: verdict === "fail" ? names(failing_tests) : [], commit: "not given", judged_by: MODEL_NAME, summary: `${summary} ${NOTE}`,
      answer: `${{ pass: "No regression", fail: "Yes, there is a regression", inconclusive: "Can't tell" }[verdict]}. ${summary} ${NOTE}`,
    };
  });
}

const CONCLUSIONS = ["success", "failure", "cancelled", "skipped", "neutral", "timed_out", "pending", "unknown"];

export function judgePatch(ai, text, lookup) {
  return ask(ai, PATCH, withLookup(text, lookup), ({ conclusion, failing_checks, reason }) => {
    const why = clean(reason, 600);
    if (!CONCLUSIONS.includes(conclusion) || !why) return null;
    const passed = conclusion === "success" ? true : ["unknown", "pending"].includes(conclusion) ? null : false;
    return {
      passed, conclusion: conclusion === "unknown" ? "neutral" : conclusion, commit: "not given", pipeline: "what you sent", failing_checks: passed === false ? names(failing_checks) : [], judged_by: MODEL_NAME,
      answer: `${passed ? "Yes, it passes" : passed === false ? "No, it doesn't pass" : "Can't tell"}. ${why} ${NOTE}`,
    };
  });
}

// The change exists, or was looked for, and nothing recorded or written can settle it.
export const openRegression = (reason) => ({ regression_found: null, verdict: "inconclusive", failing_tests: [], commit: "not given", summary: reason, answer: `Can't tell. ${reason}` });
export const openPatch = (reason) => ({ passed: null, conclusion: "neutral", commit: "not given", pipeline: "none found", failing_checks: [], answer: `Can't tell. ${reason}` });
