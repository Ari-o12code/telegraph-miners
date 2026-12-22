import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { createGitHub } from "./github.js";
import { parseTarget } from "./target.js";
import { verifyPatch, verifyRegression } from "./verify.js";

const MINUTE = 60_000;
const cache = new TtlCache();
const SETTLED = { success: 10 * MINUTE, failure: 5 * MINUTE, pass: 10 * MINUTE, fail: 10 * MINUTE };
const keepFor = (result) => SETTLED[result.verdict ?? result.conclusion] ?? MINUTE / 2;

function answer(kind, verify) {
  return (text, env) => {
    const target = parseTarget(text);
    const key = [kind, target.kind, target.owner, target.repo, target.value].join(" ").toLowerCase();
    return cache.get(key, keepFor, () => verify(createGitHub(env.GITHUB_TOKEN), target));
  };
}
const patch = answer("patch", verifyPatch);
const regression = answer("regression", verifyRegression);

export default createService({
  about: {
    service: "Patch and regression check",
    paths: ["/v1/patch?patch=owner/repo%23123", "/v1/regression?change=owner/repo@1a2b3c4"],
    sources: ["GitHub check runs, commit statuses and Actions jobs for public repositories"],
  },
  routes: {
    "/v1/patch": { params: { patch: { required: true, max: 300 } }, handle: (params, env) => patch(params.patch, env) },
    "/v1/regression": { params: { change: { required: true, max: 300 } }, handle: (params, env) => regression(params.change, env) },
  },
});
