import { notFound } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";

const HOST = "gitlab.com";
const LINK = /gitlab\.com\/((?:[\w.-]+\/)+[\w.-]+?)\/-\/(pipelines|jobs|commit|merge_requests)\/([0-9a-f]+)/i;
const RESULTS = { success: "success", failed: "failure", canceled: "cancelled", skipped: "skipped", manual: "pending", running: "pending", pending: "pending", created: "pending" };
const get = async (path) => (await fetchJson(`https://${HOST}/api/v4/projects/${path}`, { name: "GitLab", hosts: [HOST] })).data;

export function parseGitLab(text) {
  const match = text.match(LINK);
  return match ? { project: match[1], kind: match[2].toLowerCase(), id: match[3] } : null;
}

// The pipeline behind a GitLab link, with its failed jobs and the one that ran before it.
async function open({ project, kind, id }) {
  const base = encodeURIComponent(project);
  let pipeline;
  if (kind === "pipelines") pipeline = await get(`${base}/pipelines/${id}`);
  else if (kind === "jobs") pipeline = (await get(`${base}/jobs/${id}`).then((job) => (job ? get(`${base}/pipelines/${job.pipeline.id}`) : null)));
  else if (kind === "commit") pipeline = (await get(`${base}/pipelines?sha=${id}&per_page=1`))?.[0];
  else pipeline = (await get(`${base}/merge_requests/${id}/pipelines?per_page=1`))?.[0];
  if (!pipeline?.id) throw notFound(`GitLab shows no public pipeline for that link in ${project}.`);
  const jobs = (await get(`${base}/pipelines/${pipeline.id}/jobs?scope[]=failed&per_page=100`)) ?? [];
  const failing = [...new Set(jobs.filter((job) => !job.allow_failure).map(({ name }) => String(name).slice(0, 120)))];
  return { base, pipeline, failing, result: RESULTS[pipeline.status] ?? "neutral", label: `${project} pipeline ${pipeline.id}`, link: pipeline.web_url };
}

const listed = (names) => names.slice(0, 3).join(", ") + (names.length > 3 ? ` and ${names.length - 3} more` : "");

export async function gitlabPatch(target) {
  const { pipeline, failing, result, label, link } = await open(target);
  const passed = result === "success" ? true : result === "pending" ? null : false;
  return {
    passed, conclusion: result, commit: pipeline.sha, pipeline: link, failing_checks: failing.slice(0, 20),
    answer: `${passed ? "Yes" : passed === null ? "Not yet" : "No"}. ${label} on GitLab ${{ success: "passed", failure: "failed", cancelled: "was cancelled", skipped: "was skipped", pending: "hasn't finished", neutral: "has no clear result" }[result]}${failing.length > 0 && !passed ? `: ${listed(failing)}` : ""}.`,
  };
}

export async function gitlabRegression(target) {
  const { base, pipeline, failing, result, label } = await open(target);
  const outcome = (verdict, found, tests, summary) => ({ regression_found: found, verdict, failing_tests: tests.slice(0, 20), commit: pipeline.sha, summary, answer: `${{ pass: "No", fail: "Yes", inconclusive: "Can't tell" }[verdict]}. ${summary}` });
  if (result === "success") return outcome("pass", false, [], `${label} passed, so no check regressed.`);
  if (result !== "failure") return outcome("inconclusive", null, [], `${label} has no finished pass or failure to compare.`);
  const earlier = ((await get(`${base}/pipelines?ref=${encodeURIComponent(pipeline.ref)}&per_page=20`)) ?? []).find(({ id, status }) => id < pipeline.id && ["success", "failed"].includes(status));
  if (!earlier) return outcome("inconclusive", null, [], `${label} failed (${listed(failing) || "no job named"}), but GitLab shows no earlier run on ${pipeline.ref} to compare with.`);
  if (earlier.status === "success") return outcome("fail", true, failing, `${label} failed (${listed(failing) || "no job named"}) after pipeline ${earlier.id} on ${pipeline.ref} had passed.`);
  const before = new Set(((await get(`${base}/pipelines/${earlier.id}/jobs?scope[]=failed&per_page=100`)) ?? []).map(({ name }) => name));
  const fresh = failing.filter((name) => !before.has(name));
  return fresh.length > 0
    ? outcome("fail", true, fresh, `${label} failed ${listed(fresh)}, which had not failed in pipeline ${earlier.id} before it.`)
    : outcome("pass", false, [], `${label} still fails ${listed(failing)}, but the pipeline before it failed the same way.`);
}
