import { notFound } from "../../lib/errors.js";
import { toResult } from "./github.js";

const ORDER = ["failure", "timed_out", "cancelled", "pending", "success", "neutral", "skipped"];
const BROKEN = ["failure", "timed_out"];
const ANCESTORS = 3;

// The worst result decides. Skipped checks don't spoil a pass, but alone they aren't one.
export function overall(checks) {
  return ORDER.find((result) => checks.some((check) => check.result === result)) ?? null;
}

async function commitOf(github, base, where, ref) {
  const commit = await github.commit(base, ref);
  if (!commit) throw notFound(`${where} has no commit ${ref}.`);
  return commit;
}

async function open(github, target) {
  const base = await github.requirePublic(target);
  const where = `${target.owner}/${target.repo}`;
  const at = (sha, before, label) => ({
    base, sha, before, label, pipeline: `https://github.com/${where}/commit/${sha}/checks`, read: () => github.checks(base, sha),
  });
  if (target.kind === "pull") {
    const pull = await github.pull(base, target.value);
    if (!pull) throw notFound(`${where} has no pull request ${target.value}.`);
    return at(pull.head.sha, pull.base.sha, `${where}#${target.value}`);
  }
  if (target.kind === "run") {
    const run = await github.run(base, target.value, target.attempt);
    if (!run) throw notFound(`${where} has no Actions run ${target.value}${target.attempt ? ` attempt ${target.attempt}` : ""}, or it has expired.`);
    return {
      base, sha: run.head_sha, before: null, label: `${where} run ${target.value}${target.attempt ? ` attempt ${target.attempt}` : ""}`,
      // GitHub's own result for the run counts, because a job may be allowed to fail.
      final: run.status === "completed" ? toResult(run).result : null,
      pipeline: run.html_url ?? `https://github.com/${where}/actions/runs/${target.value}`,
      read: () => github.jobs(base, target.value, target.attempt),
    };
  }
  const commit = await commitOf(github, base, where, target.value);
  const before = target.before ? (await commitOf(github, base, where, target.before)).sha : commit.parents?.[0]?.sha ?? null;
  const message = String(commit.commit?.message ?? "").split("\n")[0].replace(/\s+/g, " ").trim().slice(0, 120);
  const day = String(commit.commit?.committer?.date ?? "").slice(0, 10);
  const about = target.before || !message ? "" : ` The commit is "${message}"${/^\d{4}-/.test(day) ? `, from ${day}` : ""}.`;
  const opened = at(commit.sha, before, target.before ? `${where} ${target.before.slice(0, 40)}...${target.value.slice(0, 40)}` : `${where}@${commit.sha.slice(0, 7)}`);
  return { ...opened, about };
}

// A squashed or rebased commit is often tested only on the pull request it came from.
async function viaPull(github, { base, sha, label }) {
  const pulls = await github.pullsOf(base, sha).catch(() => null);
  const pull = Array.isArray(pulls) ? pulls.find((one) => one?.merged_at) ?? pulls[0] : null;
  if (!pull?.head?.sha || pull.head.sha === sha) return null;
  const checks = await github.checks(base, pull.head.sha);
  return checks.length > 0 ? { checks, label: `${label}, tested in pull request ${pull.number},` } : null;
}

const names = (list) => {
  const shown = list.slice(0, 3).map((name) => (name.length > 60 ? `${name.slice(0, 57)}...` : name));
  return shown.join(", ") + (list.length > 3 ? ` and ${list.length - 3} more` : "");
};

const VERDICTS = {
  success: (label, checks, bad) => `Yes. ${label} passed: ${checks.filter((c) => c.result === "success").length} of ${checks.length} checks succeeded${bad.length > 0 ? `, and the failure in ${names(bad)} was allowed` : " and none failed"}.`,
  failure: (label, checks, bad) => `No. ${label} failed${bad.length > 0 ? `: ${names(bad)}` : ""}.`,
  timed_out: (label, checks, bad) => `No. ${label} timed out${bad.length > 0 ? `: ${names(bad)}` : ""}.`,
  cancelled: (label) => `No. ${label} was cancelled before its checks finished.`,
  pending: (label) => `Not yet. ${label} still has checks that haven't finished.`,
  neutral: (label) => `No. ${label} has no passing check, only neutral or skipped ones.`,
  skipped: (label) => `No. Every check on ${label} was skipped, so nothing was tested.`,
};

export async function verifyPatch(github, target) {
  const opened = await open(github, target);
  const { sha, final, pipeline, about = "" } = opened;
  let { label } = opened;
  let checks = await opened.read();
  if (checks.length === 0 && target.kind === "commit") ({ checks, label } = (await viaPull(github, opened)) ?? { checks, label });
  const conclusion = final ?? overall(checks);
  if (!conclusion) {
    if (!about) throw notFound(`${label} has no test or build results on GitHub, so I can't tell.`);
    return { passed: null, conclusion: "neutral", commit: sha, pipeline, failing_checks: [], answer: `Not verified. ${label} exists, but GitHub records no check run or commit status for it, so nothing shows that CI passed.${about}` };
  }
  const bad = checks.filter((check) => BROKEN.includes(check.result)).map((check) => check.name);
  return {
    passed: conclusion === "success",
    conclusion,
    commit: sha,
    pipeline,
    failing_checks: bad.slice(0, 20),
    answer: `${VERDICTS[conclusion](label, checks, bad)}${about}`,
  };
}

// Look back through first parents for each check's last finished result.
async function resultsBefore(github, base, sha, wanted) {
  const known = new Map();
  let next = sha;
  for (let step = 0; step < ANCESTORS && next && wanted.some((name) => !known.has(name)); step += 1) {
    const current = next;
    const [checks, commit] = await Promise.all([github.checks(base, current), github.commit(base, current)]);
    for (const { name, result } of checks) {
      if (!known.has(name) && (result === "success" || BROKEN.includes(result))) known.set(name, result);
    }
    next = commit?.parents?.[0]?.sha;
  }
  return known;
}

export async function verifyRegression(github, target) {
  const { base, sha, before, final, label, read } = await open(github, target);
  const checks = await read();
  const conclusion = final ?? overall(checks);
  if (!conclusion) throw notFound(`${label} has no test results on GitHub, so I can't tell.`);
  const failing = [...new Set(checks.filter((check) => BROKEN.includes(check.result)).map((check) => check.name))];
  const outcome = (verdict, regression_found, failing_tests, summary) => ({
    regression_found, verdict, failing_tests: failing_tests.slice(0, 20), commit: sha, summary,
    answer: `${{ pass: "No", fail: "Yes", inconclusive: "Can't tell" }[verdict]}. ${summary}`,
  });

  if (failing.length === 0 || conclusion === "success") {
    if (conclusion === "success") return outcome("pass", false, [], `No regression in ${label}: ${failing.length > 0 ? "the run passed" : "no check failed"}.`);
    return outcome("inconclusive", null, [], `${label} has no finished result to compare (${conclusion}).`);
  }
  const from = before ?? (await github.commit(base, sha))?.parents?.[0]?.sha;
  const earlier = await resultsBefore(github, base, from, failing);
  const regressed = failing.filter((name) => earlier.get(name) === "success");
  if (regressed.length > 0) {
    return outcome("fail", true, regressed, `${label} broke ${regressed.length === 1 ? "a check" : `${regressed.length} checks`} that passed before it: ${names(regressed)}.`);
  }
  const unknown = failing.filter((name) => !earlier.has(name));
  if (unknown.length > 0) return outcome("inconclusive", null, [], `${label} fails ${names(unknown)}, but I found no earlier result to compare with.`);
  return outcome("pass", false, [], `${label} still fails ${names(failing)}, but that was already failing before it.`);
}
