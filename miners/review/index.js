import { TtlCache } from "../../lib/cache.js";
import { notCovered } from "../../lib/errors.js";
import { createService } from "../../lib/service.js";
import { weighAlert } from "./alert.js";
import { looksLikeCode, reviewCode } from "./code.js";
import { judgeSecurity } from "./judge.js";
import { reviewAdvisory, reviewContract, reviewRepository } from "./others.js";
import { complete, jsonPins, listPackages, namedPackage, parsePackage, reviewPackages } from "./packages.js";
import { parseSite, reviewSite } from "./site.js";
import { reviewWords } from "./words.js";

const MINUTE = 60_000;
const cache = new TtlCache();
const ADVISORY = /\bCVE-\d{4}-\d{4,}\b|\bGHSA(?:-[0-9a-z]{4}){3}\b/gi;
const REPOSITORY = /\bhttps?:\/\/(?:www\.)?(?:github|gitlab)\.com\/[\w.-]+\/[\w.-]+/i;

const CONTRACT = /\b0x[0-9a-f]{40}\b/i;
// A script or build file that only mentions a web address.
const BUILD_STEPS = /\b(?:FROM|RUN|ADD|COPY|ENTRYPOINT)\s+\S|\b(?:curl|wget)\s+\S|\bfetch\(|<script/;
const MAX_PACKAGES = 8;
const wordy = (text) => text.trim().length >= 25 && /\s/.test(text.trim());

// Known packages first: a published record beats a reading of the text.
async function findPackages(target) {
  const text = target.replace(ADVISORY, " ");
  if (target.length > 1500 || (/[;{}]|=>/.test(target) && !/==|"\s*:\s*"/.test(target))) return [];
  const pins = jsonPins(target).slice(0, MAX_PACKAGES);
  if (pins.length > 0) return pins;
  let one = null;
  try {
    one = target.length <= 500 && !/\n/.test(target.trim()) ? parsePackage(text) : null;
  } catch (error) {
    if (error.code !== "not_covered") throw error;
  }
  if (one) return [one];
  const listed = (await Promise.all(listPackages(text).slice(0, MAX_PACKAGES).map((item) => (item.ecosystem ? item : complete(item))))).filter(Boolean);
  if (listed.length > 0) return listed;
  const named = looksLikeCode(target) ? null : namedPackage(text);
  const latest = named ? await complete(named) : null;
  return latest ? [latest] : [];
}

async function readCode(target, ai, question) {
  // The question can say where the code runs, which decides how bad a weakness is.
  const whole = !question || target.includes(question) ? target : question.includes(target) ? question : `${target}\n\n${question}`;
  const known = looksLikeCode(target) ? reviewCode(target, question) : null;
  if (ai && wordy(target)) {
    try {
      return await judgeSecurity(ai, whole, { known: known?.issues.join(", ") });
    } catch (error) {
      if (!known && !reviewWords(whole)) throw error;
    }
  }
  const described = known?.vulnerability_count ? null : reviewWords(whole);
  if (described ?? known) return described ?? known;
  throw notCovered("Send a package with its version, a contract address, a repository, a site address or the code to check.");
}

export async function review(target, ai, question = "") {
  const advisories = [...new Set((target.match(ADVISORY) ?? []).map((id) => id.toUpperCase()))].map((id) => (id.startsWith("GHSA") ? `GHSA${id.slice(4).toLowerCase()}` : id));
  const contract = target.match(CONTRACT)?.[0];
  if (contract && !/[;{}]/.test(target)) return cache.get(`contract ${target.toLowerCase()}`, 60 * MINUTE, () => reviewContract(contract, target, ai));
  const repository = target.match(REPOSITORY);
  if (repository && !/[;{}]/.test(target)) {
    const [, host, path] = repository[0].match(/(github\.com|gitlab\.com)\/([\w.-]+\/[\w.-]+)/i);
    return cache.get(`repository ${path.toLowerCase()}`, 60 * MINUTE, () => reviewRepository(host.toLowerCase(), path.replace(/(?:\.git|\.)$/i, "")));
  }
  const site = repository || BUILD_STEPS.test(target) ? null : parseSite(target);
  const packages = site ? [] : await findPackages(target);
  const advisory = (advisories[0] ?? question.match(ADVISORY)?.[0])?.toUpperCase();
  if (packages.length > 0) return cache.get(JSON.stringify([packages, advisory, question]), 60 * MINUTE, () => reviewPackages(packages, advisory, `${target} ${question}`)).then((found) => (packages.length === 1 ? weighAlert(found, packages[0], `${target} ${question}`) : found));
  if (site) return cache.get(`site ${site}`, 10 * MINUTE, () => reviewSite(site));
  if (advisories.length > 0 && target.length < 200) return cache.get(advisories[0], 60 * MINUTE, () => reviewAdvisory(advisories[0]));
  return cache.get(`text ${target} ${question}`, 60 * MINUTE, () => readCode(target, ai, question));
}

export default createService({
  about: {
    service: "Code and package security review",
    paths: ["/v1/review?target=npm%20lodash%204.17.15"],
    sources: ["OSV.dev", "deps.dev", "Sourcify", "OpenSSF Scorecard", "the response headers of a site you name", "code judged by gpt-oss-120b on Workers AI, with pattern checks"],
  },
  tellsRefusals: true,
  kinds: { package: /\d+\.\d+/, advisory: /CVE-|GHSA-/i, address: /\b0x[0-9a-f]{40}\b/i, repository: /github\.com|gitlab\.com/i, site: /https?:/i, code: /[{};]|=>|\w\(/, lines: /\n/, sentence: /\?/ },
  routes: {
    "/v1/review": { reads: "target", params: { target: { required: true, max: 6000, multiline: true } }, handle: ({ target, question }, env) => review(target, env.AI, question) },
  },
});
