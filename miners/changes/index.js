import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { createGitHub } from "./github.js";
import { patchFromText, regressionFromText } from "./results.js";
import { parseTarget } from "./target.js";
import { verifyPatch, verifyRegression } from "./verify.js";

const MINUTE = 60_000;
const cache = new TtlCache();
const SETTLED = { success: 10 * MINUTE, failure: 5 * MINUTE, pass: 10 * MINUTE, fail: 10 * MINUTE };
const keepFor = (result) => SETTLED[result.verdict ?? result.conclusion] ?? MINUTE / 2;

function lookUp(kind, verify, target, env) {
  const key = [kind, target.kind, target.owner, target.repo, target.value, target.before, target.attempt].join(" ").toLowerCase();
  return cache.get(key, keepFor, () => verify(createGitHub(env.GITHUB_TOKEN), target));
}

// GitHub's record comes first. Results in the question count only when GitHub gives none.
function answer(kind, verify, fromText) {
  return async (text, env) => {
    try {
      return await lookUp(kind, verify, parseTarget(text), env);
    } catch (error) {
      if (!["bad_input", "not_found", "source_unavailable"].includes(error.code)) throw error;
      const read = fromText(text);
      if (read) return read;
      throw error;
    }
  };
}
const patch = answer("patch", verifyPatch, patchFromText);
const regression = answer("regression", verifyRegression, regressionFromText);

export default createService({
  about: {
    service: "Patch and regression check",
    paths: ["/v1/patch?patch=owner/repo%23123", "/v1/regression?change=owner/repo@1a2b3c4"],
    sources: ["GitHub check runs, commit statuses and Actions jobs for public repositories", "test results written in the question"],
  },
  routes: {
    "/v1/patch": { params: { patch: { required: true, max: 2000, multiline: true } }, handle: (params, env) => patch(params.patch, env) },
    "/v1/regression": { params: { change: { required: true, max: 2000, multiline: true } }, handle: (params, env) => regression(params.change, env) },
  },
});
