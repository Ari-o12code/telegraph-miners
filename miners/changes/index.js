import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { createGitHub } from "./github.js";
import { gitlabPatch, gitlabRegression, parseGitLab } from "./gitlab.js";
import { judgePatch, judgeRegression, openPatch, openRegression } from "./judge.js";
import { patchFromText, regressionFromText } from "./results.js";
import { faultIn, isStatistics, judgeStatistics, workedOut } from "./stats.js";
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

// Words, results or code to judge, and not only the name of a change.
const FACTS = 60;
const RESULTS = /\b(?:pass(?:ed|es)?|fail(?:ed|s|ure)?|errors?|exit(?:ed)? (?:code|with)|green|red|timed out)\b/i;
const hasFacts = (text) => (text.length >= FACTS || RESULTS.test(text)) && /\s/.test(text.trim());

// A recorded result comes first, then the results or code in the question.
function answer(kind, verify, { gitlab, fromText, judge, open }) {
  return async (named, env, text = named) => {
    let lookup;
    try {
      const target = parseGitLab(named);
      return target ? await cache.get(`${kind} gitlab ${JSON.stringify(target)}`, keepFor, () => gitlab(target)) : await lookUp(kind, verify, parseTarget(named), env);
    } catch (error) {
      if (!["bad_input", "not_found", "source_unavailable"].includes(error.code)) throw error;
      const read = fromText(text);
      if (error.code !== "bad_input") lookup = error.message;
      if (hasFacts(text) && env.AI) {
        try {
          return await cache.get(`${kind} ${text}`, 30 * MINUTE, () => judge(env.AI, text, lookup));
        } catch {
          // Without the model, a plain reading still stands.
          if (!read && lookup) return open(lookup);
          if (!read) return open("The language model that reads free text didn't answer, so I couldn't judge this. A link to a GitHub or GitLab change still works.");
        }
      }
      if (read) return read;
      if (error.code === "not_found") return open(error.message);
      throw error;
    }
  };
}
const patch = answer("patch", verifyPatch, { gitlab: gitlabPatch, fromText: patchFromText, judge: judgePatch, open: openPatch });
const software = answer("regression", verifyRegression, { gitlab: gitlabRegression, fromText: regressionFromText, judge: judgeRegression, open: openRegression });

// "Regression" can also mean the statistical kind.
async function regression({ change, question = "" }, env) {
  const text = change.includes(question) ? change : question.includes(change) ? question : `${change}\n${question}`;
  if (!isStatistics(text)) return software(change, env, text);
  const worked = workedOut(text);
  if (worked) return worked;
  const known = faultIn(text);
  if (!env.AI) return known ?? software(change, env, text);
  return cache.get(`statistics ${text}`, 30 * MINUTE, () => judgeStatistics(env.AI, text)).catch((error) => { if (known) return known; throw error; });
}

export default createService({
  about: {
    service: "Patch and regression check",
    paths: ["/v1/patch?patch=owner/repo%23123", "/v1/regression?change=owner/repo@1a2b3c4"],
    sources: ["GitHub check runs, commit statuses and Actions jobs for public repositories", "GitLab.com pipelines", "test results, logs or code in the question, judged by gpt-oss-120b on Workers AI"],
  },
  tellsRefusals: true,
  kinds: { github: /github\.com|[\w-]+\/[\w.-]+[@#]/i, gitlab: /gitlab/i, results: /\b(?:pass|fail)/i, code: /[{};]|^[+-]\s/m, metric: /\d(?:\.\d+)?\s*(?:%|ms|s\b|mb)/i, before_after: /before|after|baseline|previous/i, sentence: /\?/ },
  routes: {
    "/v1/patch": { reads: "patch", params: { patch: { required: true, max: 6000, multiline: true } }, handle: (params, env) => patch(params.patch, env) },
    "/v1/regression": { reads: "change", params: { change: { required: true, max: 6000, multiline: true } }, handle: (params, env) => regression(params, env) },
  },
});
