import { badInput } from "../../lib/errors.js";

const REPO = "([A-Za-z0-9][A-Za-z0-9-]{0,38})/([A-Za-z0-9._-]{1,100}?)(?:\\.git)?";
const NOT_OWNERS = new Set(["orgs", "settings", "marketplace", "features", "topics", "search"]);

const FORMS = [
  [new RegExp(`github\\.com/${REPO}/pull/(\\d{1,9})(?!\\d)`, "i"), "pull"],
  [new RegExp(`github\\.com/${REPO}/actions/runs/(\\d{1,15})(?!\\d)`, "i"), "run"],
  [new RegExp(`github\\.com/${REPO}/commits?/([0-9a-f]{7,40})\\b`, "i"), "commit"],
  [new RegExp(`(?:^|\\s)${REPO}#(\\d{1,9})(?!\\d)`, "i"), "pull"],
  [new RegExp(`(?:^|\\s)${REPO}@([0-9a-f]{7,40})\\b`, "i"), "commit"],
  [new RegExp(`(?:github\\.com/|^|\\s)${REPO}[\\s,:]+(?:pull request|pull|pr)\\s*#?(\\d{1,9})(?!\\d)`, "i"), "pull"],
  [new RegExp(`(?:github\\.com/|^|\\s)${REPO}[\\s,:]+(?:(?:github )?actions |workflow |ci )?run(?: id)?\\s*#?(\\d{6,15})(?!\\d)`, "i"), "run"],
  [new RegExp(`(?:github\\.com/|^|\\s)${REPO}[\\s,:]+(?:commit |sha |at )?([0-9a-f]{7,40})\\b`, "i"), "commit"],
];

const BACKWARDS = [
  [new RegExp(`(?:pull request|pull|pr)\\s*#?(\\d{1,9})\\s+(?:in|of|on|from)\\s+(?:https://)?(?:github\\.com/)?${REPO}(?=[\\s,?]|$)`, "i"), "pull"],
  [new RegExp(`run(?: id)?\\s*#?(\\d{6,15})\\s+(?:in|of|on|from)\\s+(?:https://)?(?:github\\.com/)?${REPO}(?=[\\s,?]|$)`, "i"), "run"],
  [new RegExp(`(?:commit|sha)\\s+([0-9a-f]{7,40})\\s+(?:in|of|on|from)\\s+(?:https://)?(?:github\\.com/)?${REPO}(?=[\\s,?]|$)`, "i"), "commit"],
];

function build(kind, owner, repo, value) {
  if (NOT_OWNERS.has(owner.toLowerCase()) || /^\.+$/.test(repo)) return null;
  return { kind, owner, repo, value: kind === "commit" ? value.toLowerCase() : value };
}

// Read one GitHub pull request, commit or Actions run out of the text.
export function parseTarget(text) {
  for (const [pattern, kind] of BACKWARDS) {
    const match = text.match(pattern);
    const target = match && build(kind, match[2], match[3], match[1]);
    if (target) return target;
  }
  for (const [pattern, kind] of FORMS) {
    const match = text.match(pattern);
    const target = match && build(kind, match[1], match[2], match[3]);
    if (target) return target;
  }
  throw badInput("Name a public GitHub repository and one pull request, commit or Actions run, for example owner/repo#123 or owner/repo@1a2b3c4. Or send the test results themselves.");
}
