import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createGitHub } from "../miners/changes/github.js";
import { parseTarget } from "../miners/changes/target.js";
import { overall, verifyPatch, verifyRegression } from "../miners/changes/verify.js";
import service from "../miners/changes/index.js";
import { call, get, json, mockFetch, openLimits } from "./helpers.js";

afterEach(() => mock.restoreAll());
const HOST = "api.github.com";
const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);

test("reads pull requests, commits and runs from the ways people write them", () => {
  const cases = {
    "https://github.com/cli/cli/pull/123": ["pull", "cli", "cli", "123"],
    "https://github.com/cli/cli/pull/123/files": ["pull", "cli", "cli", "123"],
    "cli/cli#123": ["pull", "cli", "cli", "123"],
    "cli/cli PR 123": ["pull", "cli", "cli", "123"],
    "cli/cli pull request #123": ["pull", "cli", "cli", "123"],
    "pull request 123 in cli/cli": ["pull", "cli", "cli", "123"],
    "https://github.com/cli/cli/actions/runs/9876543210": ["run", "cli", "cli", "9876543210"],
    "https://github.com/cli/cli/actions/runs/9876543210/job/5": ["run", "cli", "cli", "9876543210"],
    "cli/cli run 9876543210": ["run", "cli", "cli", "9876543210"],
    "https://github.com/cli/cli/commit/ABCDEF1": ["commit", "cli", "cli", "abcdef1"],
    "cli/cli@abcdef1": ["commit", "cli", "cli", "abcdef1"],
    "cli/cli commit abcdef1": ["commit", "cli", "cli", "abcdef1"],
    "Did commit abcdef1 in vercel/next.js pass CI?": ["commit", "vercel", "next.js", "abcdef1"],
    "In the repository cli/cli, did the CI/CD run with id 9876543210 pass and/or fail?": ["run", "cli", "cli", "9876543210"],
    "Repository: cli/cli. Commit: abcdef1234. Did the build pass?": ["commit", "cli", "cli", "abcdef1234"],
    "https://github.com/cli/cli, PR #123": ["pull", "cli", "cli", "123"],
    "Did run 9876543210 of cli/cli (commit abcdef1) succeed?": ["run", "cli", "cli", "9876543210"],
    "octo/repo.git@abcdef1": ["commit", "octo", "repo", "abcdef1"],
  };
  for (const [text, [kind, owner, repo, value]] of Object.entries(cases)) assert.deepEqual(parseTarget(text), { kind, owner, repo, value }, text);
  assert.deepEqual(parseTarget("https://github.com/cli/cli/actions/runs/9876543210/attempts/2"), { kind: "run", owner: "cli", repo: "cli", value: "9876543210", attempt: "2" });
  assert.deepEqual(parseTarget("https://github.com/cli/cli/compare/v2.1.0...v2.2.0"), { kind: "compare", owner: "cli", repo: "cli", value: "v2.2.0", before: "v2.1.0" });
  const between = { kind: "compare", owner: "cli", repo: "cli", value: "abcdef2", before: "abcdef1" };
  for (const text of ["Did tests break in cli/cli between abcdef1 and abcdef2?", "cli/cli: abcdef2 compared with abcdef1", "cli/cli from abcdef1 to abcdef2"]) assert.deepEqual(parseTarget(text), between, text);
  for (const bad of ["a/b#1 and c/d#2", "cli/cli #1 and #2", "cli/cli abcdef1 abcdef2", "cli/cli runs 9876543210 and run 9876543211 run 9876543212", "does this build?", "https://gitlab.com/a/b/-/merge_requests/1", "../..#1", "a/..#1", "x"]) assert.throws(() => parseTarget(bad), { status: 400 }, bad);
});

test("the worst result decides", () => {
  const of = (...results) => overall(results.map((result) => ({ result })));
  assert.equal(of("success", "skipped", "neutral"), "success");
  assert.equal(of("success", "pending"), "pending");
  assert.equal(of("success", "pending", "failure"), "failure");
  assert.equal(of("skipped"), "skipped");
  assert.equal(of(), null);
});

// A small public repository: checks by commit, and parents by commit.
function repo({ checks = {}, statuses = {}, parents = {}, extra = {}, about = { private: false, full_name: "o/r" } }) {
  return mockFetch({
    [HOST]: (url) => {
      const path = url.pathname;
      if (path === "/repos/o/r") return json(about);
      if (extra[path]) return json(extra[path]);
      const [, sha, rest] = path.match(/^\/repos\/o\/r\/commits\/([0-9a-f]+)(\/.*)?$/) ?? [];
      if (!sha) return json({}, 404);
      if (rest === "/check-runs") {
        const all = (checks[sha] ?? []).map(([name, conclusion]) => ({ name, status: conclusion === "pending" ? "in_progress" : "completed", conclusion: conclusion === "pending" ? null : conclusion }));
        const page = Number(url.searchParams.get("page"));
        return json({ total_count: all.length, check_runs: all.slice((page - 1) * 100, page * 100) });
      }
      if (rest === "/status") return json({ state: "pending", total_count: (statuses[sha] ?? []).length, statuses: (statuses[sha] ?? []).map(([context, state]) => ({ context, state })) });
      return json({ sha, parents: parents[sha] ? [{ sha: parents[sha] }] : [] });
    },
  });
}
const commit = { kind: "commit", owner: "o", repo: "r", value: A };
const hub = createGitHub();

test("a patch passes only when something passed and nothing failed", async () => {
  repo({ checks: { [A]: [["build", "success"], ["lint", "skipped"]] } });
  const good = await verifyPatch(hub, commit);
  assert.deepEqual([good.passed, good.conclusion, good.commit], [true, "success", A]);
  mock.restoreAll();
  repo({ checks: { [A]: [["build", "success"], ["test", "failure"]] } });
  const bad = await verifyPatch(hub, commit);
  assert.deepEqual([bad.passed, bad.conclusion, bad.failing_checks], [false, "failure", ["test"]]);
  mock.restoreAll();
  repo({ checks: { [A]: [["build", "success"]] }, statuses: { [A]: [["ci/old", "error"]] } });
  assert.equal((await verifyPatch(hub, commit)).passed, false);
  mock.restoreAll();
  repo({ checks: { [A]: [["build", "pending"]] } });
  assert.match((await verifyPatch(hub, commit)).answer, /^Not yet/);
  mock.restoreAll();
  repo({});
  await assert.rejects(verifyPatch(hub, commit), { status: 404 });
});

test("a failure on a later page is still seen, and too many pages means can't tell", async () => {
  const many = (count) => Array.from({ length: count }, (_, i) => [`job ${i}`, "success"]);
  repo({ checks: { [A]: [...many(150), ["last", "failure"]] } });
  assert.equal((await verifyPatch(hub, commit)).passed, false);
  mock.restoreAll();
  repo({ checks: { [A]: many(301) } });
  await assert.rejects(verifyPatch(hub, commit), { status: 503 });
});

test("a private or missing repository is never described", async () => {
  const calls = repo({ checks: { [A]: [["build", "success"]] }, about: { private: true, full_name: "o/r" } });
  await assert.rejects(verifyPatch(createGitHub("token"), commit), { status: 404 });
  assert.equal(calls.length, 1);
});

test("a regression is a check that passed before and fails now", async () => {
  repo({ checks: { [A]: [["test", "failure"], ["build", "success"]], [B]: [["test", "success"]] }, parents: { [A]: B } });
  const found = await verifyRegression(hub, commit);
  assert.deepEqual([found.regression_found, found.verdict, found.failing_tests], [true, "fail", ["test"]]);
  assert.match(found.answer, /^Yes\. /);
});

test("an old failure isn't blamed on the change", async () => {
  repo({ checks: { [A]: [["test", "failure"]], [B]: [["test", "failure"]] }, parents: { [A]: B } });
  const found = await verifyRegression(hub, commit);
  assert.deepEqual([found.regression_found, found.verdict], [false, "pass"]);
  assert.match(found.answer, /already failing/);
});

test("it looks further back when the parent has no result, then admits it can't tell", async () => {
  repo({ checks: { [A]: [["test", "failure"]], [C]: [["test", "success"]] }, parents: { [A]: B, [B]: C } });
  assert.equal((await verifyRegression(hub, commit)).regression_found, true);
  mock.restoreAll();
  repo({ checks: { [A]: [["test", "failure"]] }, parents: { [A]: B, [B]: C } });
  const unknown = await verifyRegression(hub, commit);
  assert.deepEqual([unknown.regression_found, unknown.verdict], [null, "inconclusive"]);
});

test("a pull request is compared with its base, and a run with the commit before it", async () => {
  repo({ checks: { [A]: [["test", "failure"]], [C]: [["test", "success"]] }, extra: { "/repos/o/r/pulls/7": { head: { sha: A }, base: { sha: C } } } });
  assert.equal((await verifyRegression(hub, { ...commit, kind: "pull", value: "7" })).regression_found, true);
  mock.restoreAll();
  repo({
    checks: { [B]: [["test", "success"]] }, parents: { [A]: B },
    extra: { "/repos/o/r/actions/runs/123456": { name: "CI", head_sha: A }, "/repos/o/r/actions/runs/123456/jobs": { total_count: 1, jobs: [{ name: "test", status: "completed", conclusion: "failure" }] } },
  });
  const run = { ...commit, kind: "run", value: "123456" };
  assert.equal((await verifyRegression(hub, run)).regression_found, true);
  assert.equal((await verifyPatch(hub, run)).pipeline, "https://github.com/o/r/actions/runs/123456");
});

test("a run's own result decides, and an attempt is read as that attempt", async () => {
  const path = "/repos/o/r/actions/runs/123456";
  const jobs = { total_count: 2, jobs: [{ name: "test", status: "completed", conclusion: "success" }, { name: "nightly", status: "completed", conclusion: "failure" }] };
  repo({ extra: { [`${path}/attempts/1`]: { head_sha: A, status: "completed", conclusion: "success", html_url: "https://github.com/o/r/actions/runs/123456/attempts/1" }, [`${path}/attempts/1/jobs`]: jobs } });
  const run = { ...commit, kind: "run", value: "123456", attempt: "1" };
  const passed = await verifyPatch(hub, run);
  assert.deepEqual([passed.passed, passed.failing_checks], [true, ["nightly"]]);
  assert.match(passed.answer, /nightly was allowed/);
  assert.equal((await verifyRegression(hub, run)).regression_found, false);
  await assert.rejects(verifyPatch(hub, { ...run, attempt: "2" }), { status: 404 });
});

test("two commits are compared in the order given", async () => {
  repo({ checks: { [A]: [["test", "failure"]], [C]: [["test", "success"]] }, parents: { [A]: B } });
  const found = await verifyRegression(hub, { ...commit, kind: "compare", value: A, before: C });
  assert.deepEqual([found.regression_found, found.failing_tests], [true, ["test"]]);
});

test("a renamed repository is followed inside GitHub only", async () => {
  let to = "https://api.github.com/repositories/1";
  const seen = mockFetch({ [HOST]: (url) => (url.pathname === "/repos/o/r" ? new Response(null, { status: 301, headers: { location: to } }) : json({ private: false, full_name: "new/name" })) });
  assert.equal(await hub.requirePublic(commit), "/repos/new/name");
  to = "https://evil.test/";
  await assert.rejects(hub.requirePublic(commit), { status: 503 });
  assert.ok(seen.every((url) => url.hostname === HOST));
});

test("the endpoint works and never shows the token", async () => {
  repo({ checks: { [A]: [["build", "success"]] } });
  const { status, body } = await call(service, get(`/v1/patch?patch=o/r@${A}`), { ...openLimits, GITHUB_TOKEN: "secret-token" });
  assert.equal(status, 200);
  assert.equal(body.passed, true);
  assert.doesNotMatch(JSON.stringify(body), /secret-token/);
});

test("a commit that fixes an issue is read as the commit, and says so when nothing was recorded", async () => {
  assert.deepEqual(parseTarget("o/r commit abcdef1 fixes #2762 (quoted names)"), { kind: "commit", owner: "o", repo: "r", value: "abcdef1" });
  mockFetch({ [HOST]: (url) => (url.pathname === "/repos/o/r" ? json({ private: false, full_name: "o/r" }) : /check-runs$/.test(url.pathname) ? json({ total_count: 0, check_runs: [] }) : /status$/.test(url.pathname) ? json({ total_count: 0, statuses: [] }) : /pulls$/.test(url.pathname) ? json([]) : json({ sha: A, parents: [], commit: { message: "Fix quoted names\n\nmore", committer: { date: "2018-08-20T10:00:00Z" } } })) });
  const found = await verifyPatch(createGitHub(), { kind: "commit", owner: "o", repo: "r", value: "abcdef1" });
  assert.equal(found.passed, null);
  assert.match(found.answer, /^Not verified\. .*"Fix quoted names", from 2018-08-20\.$/);
});
