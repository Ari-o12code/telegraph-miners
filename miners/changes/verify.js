import { notFound } from "../../lib/errors.js";

const ORDER = ["failure", "timed_out", "cancelled", "pending", "success", "neutral", "skipped"];
const BROKEN = ["failure", "timed_out"];
const ANCESTORS = 3;

// The worst result decides. Skipped checks don't spoil a pass, but alone they aren't one.
export function overall(checks) {
  return ORDER.find((result) => checks.some((check) => check.result === result)) ?? null;
}

async function open(github, target) {
  const base = await github.requirePublic(target);
  const where = `${target.owner}/${target.repo}`;
  if (target.kind === "pull") {
    const pull = await github.pull(base, target.value);
    if (!pull) throw notFound(`${where} has no pull request ${target.value}.`);
    return { base, sha: pull.head.sha, before: pull.base.sha, label: `${where}#${target.value}`, read: () => github.checks(base, pull.head.sha) };
  }
  if (target.kind === "run") {
    const run = await github.run(base, target.value);
    if (!run) throw notFound(`${where} has no Actions run ${target.value}, or it has expired.`);
    return { base, sha: run.head_sha, before: null, run, label: `${where} run ${target.value}`, read: () => github.jobs(base, target.value) };
  }
  const commit = await github.commit(base, target.value);
  if (!commit) throw notFound(`${where} has no commit ${target.value}.`);
  return { base, sha: commit.sha, before: commit.parents?.[0]?.sha ?? null, label: `${where}@${commit.sha.slice(0, 7)}`, read: () => github.checks(base, commit.sha) };
}

const names = (list) => {
  const shown = list.slice(0, 3).map((name) => (name.length > 60 ? `${name.slice(0, 57)}...` : name));
  return shown.join(", ") + (list.length > 3 ? ` and ${list.length - 3} more` : "");
};

const VERDICTS = {
  success: (label, checks) => `Yes. ${label} passed: ${checks.filter((c) => c.result === "success").length} of ${checks.length} checks succeeded and none failed.`,
  failure: (label, checks, bad) => `No. ${label} failed: ${names(bad)}.`,
  timed_out: (label, checks, bad) => `No. ${label} timed out: ${names(bad)}.`,
  cancelled: (label) => `No. ${label} was cancelled before its checks finished.`,
  pending: (label) => `Not yet. ${label} still has checks that haven't finished.`,
  neutral: (label) => `No. ${label} has no passing check, only neutral or skipped ones.`,
  skipped: (label) => `No. Every check on ${label} was skipped, so nothing was tested.`,
};

export async function verifyPatch(github, target) {
  const { sha, run, label, read } = await open(github, target);
  const checks = await read();
  const conclusion = overall(checks);
  if (!conclusion) throw notFound(`${label} has no test or build results on GitHub, so I can't tell.`);
  const bad = checks.filter((check) => BROKEN.includes(check.result)).map((check) => check.name);
  return {
    passed: conclusion === "success",
    conclusion,
    commit: sha,
    pipeline: run?.name ?? `${checks.length} GitHub checks`,
    failing_checks: bad.slice(0, 20),
    answer: VERDICTS[conclusion](label, checks, bad),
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
  const { base, sha, before, label, read } = await open(github, target);
  const checks = await read();
  const conclusion = overall(checks);
  if (!conclusion) throw notFound(`${label} has no test results on GitHub, so I can't tell.`);
  const failing = [...new Set(checks.filter((check) => BROKEN.includes(check.result)).map((check) => check.name))];
  const outcome = (verdict, regression_found, failing_tests, summary) => ({
    regression_found, verdict, failing_tests: failing_tests.slice(0, 20), commit: sha, summary,
    answer: `${{ pass: "No", fail: "Yes", inconclusive: "Can't tell" }[verdict]}. ${summary}`,
  });

  if (failing.length === 0) {
    if (conclusion === "success") return outcome("pass", false, [], `No regression in ${label}: no check failed.`);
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
