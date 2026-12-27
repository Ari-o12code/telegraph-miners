import { TtlCache } from "../../lib/cache.js";
import { notCovered } from "../../lib/errors.js";
import { createService } from "../../lib/service.js";
import { looksLikeCode, reviewCode } from "./code.js";
import { parsePackage, reviewPackage } from "./packages.js";
import { parseSite, reviewSite } from "./site.js";

const MINUTE = 60_000;
const cache = new TtlCache();
const ADVISORY = /\bCVE-\d{4}-\d{4,}\b|\bGHSA(?:-[0-9a-z]{4}){3}\b/gi;
const REPOSITORY = /\bhttps?:\/\/(?:www\.)?(?:github|gitlab)\.com\/[\w.-]+\/[\w.-]+/i;

export function review(target) {
  if (/^(0x[0-9a-f]{40})$/i.test(target)) throw notCovered("I can't read a contract from its address. Send the part of its source you want checked.");
  if (/^CVE-\d{4}-\d+$/i.test(target)) throw notCovered("That is a vulnerability, not something to review. Send a package, some code or a site.");
  const site = parseSite(target);
  if (site && !REPOSITORY.test(target)) return cache.get(`site ${site}`, 10 * MINUTE, () => reviewSite(site));
  if (site) throw notCovered("I don't scan whole repositories. Send one package and version, or a piece of code.");
  const advisories = [...new Set((target.match(ADVISORY) ?? []).map((id) => id.toUpperCase()))];
  const found = target.length <= 500 && !/[;{}]|=>|\n/.test(target) ? parsePackage(target.replace(ADVISORY, " ")) : null;
  if (found && advisories.length > 1) throw notCovered("Ask about one advisory at a time.");
  if (found) return cache.get(JSON.stringify([found, advisories]), 60 * MINUTE, () => reviewPackage(found, advisories[0]));
  if (looksLikeCode(target)) return reviewCode(target);
  throw notCovered("Send a package with its version, a piece of code or a site address.");
}

export default createService({
  about: {
    service: "Code and package security review",
    paths: ["/v1/review?target=npm%20lodash%204.17.15"],
    sources: ["OSV.dev", "pattern checks on the code you send", "the response headers of a site you name"],
  },
  routes: {
    "/v1/review": { params: { target: { required: true, max: 2000, multiline: true } }, handle: ({ target }) => review(target) },
  },
});
