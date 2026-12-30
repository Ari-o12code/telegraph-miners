import { notFound, unavailable } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";

const HOST = "api.github.com";
const MAX_PAGES = 3;

export function createGitHub(token) {
  const get = async (path) => {
    const { status, data } = await fetchJson(`https://${HOST}${path}`, {
      name: "GitHub",
      hosts: [HOST],
      moves: 1,
      headers: {
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
    });
    return status === 404 ? null : data;
  };

  return {
    // Checked on every lookup, so a token that can see more still answers for public code only.
    async requirePublic({ owner, repo }) {
      const found = await get(`/repos/${owner}/${repo}`);
      if (!found || found.private !== false) throw notFound(`I can't find a public GitHub repository called ${owner}/${repo}.`);
      return `/repos/${found.full_name}`;
    },
    pull: (base, number) => get(`${base}/pulls/${number}`),
    commit: (base, ref) => get(`${base}/commits/${encodeURIComponent(ref)}?per_page=1`),
    pullsOf: (base, sha) => get(`${base}/commits/${sha}/pulls?per_page=5`),
    run: (base, id, attempt) => get(`${base}/actions/runs/${id}${attempt ? `/attempts/${attempt}` : ""}`),

    async jobs(base, id, attempt) {
      return readPages(get, `${base}/actions/runs/${id}/${attempt ? `attempts/${attempt}/jobs?` : "jobs?filter=latest&"}`, "jobs");
    },

    // Check runs and the older commit statuses, as one list of name and result.
    async checks(base, sha) {
      const [runs, combined] = await Promise.all([
        readPages(get, `${base}/commits/${sha}/check-runs?filter=latest&`, "check_runs"),
        get(`${base}/commits/${sha}/status?per_page=100`),
      ]);
      const statuses = combined?.statuses ?? [];
      if ((combined?.total_count ?? 0) > statuses.length) throw unavailable("That commit has more checks than I can read, so I can't tell.");
      return [...runs, ...statuses.map(({ context, state }) => ({ name: context, result: { success: "success", pending: "pending" }[state] ?? "failure" }))];
    },
  };
}

async function readPages(get, path, field) {
  const found = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const data = await get(`${path}per_page=100&page=${page}`);
    const items = data?.[field] ?? [];
    found.push(...items);
    if (found.length >= (data?.total_count ?? 0) || items.length === 0) return found.map(toResult);
  }
  throw unavailable("That change has more checks than I can read, so I can't tell.");
}

const RESULTS = { startup_failure: "failure", action_required: "pending", stale: "neutral" };

export function toResult({ name, status, conclusion }) {
  return { name, result: status === "completed" ? RESULTS[conclusion] ?? conclusion ?? "neutral" : "pending" };
}
