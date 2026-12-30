import { badInput } from "../../lib/errors.js";

const NAME = "([A-Za-z0-9][A-Za-z0-9-]{0,38})/([A-Za-z0-9._-]{1,100})";
const LINKED = new RegExp(`github\\.com/${NAME}`, "gi");
const PLAIN = new RegExp(`(?<![\\w./:@-])${NAME}(?![\\w/])`, "g");
const NOT_OWNERS = new Set(["orgs", "settings", "marketplace", "features", "topics", "search"]);
// Words people join with a slash, which are not repositories.
const NOT_REPOS = /^(?:and\/or|ci\/cd|yes\/no|true\/false|pass\/fail|pass\/failed|passed\/failed|build\/test|before\/after|n\/a|he\/she|input\/output|i\/o|refs\/(?:heads|tags)|actions\/runs)$/i;
// Letters alone can be a word, and digits alone can be a run or a date, unless the text says commit.
const HASH = /(?<![\w-])(?:[0-9a-f]{40}|(?=[0-9]*[a-f])(?=[a-f]*[0-9])[0-9a-f]{7,39}|(?<=(?:@|\bcommit\s|\bsha\s|\/commits?\/))[0-9a-f]{7,39})(?![\w-])/gi;
const REF = "([A-Za-z0-9][A-Za-z0-9._-]{0,79})";
const RUN = /\/actions\/runs\/(\d{1,15})(?:\/attempts\/(\d{1,4}))?(?!\d)|\b(?:run|workflow)(?:\s+(?:with\s+)?(?:id|number))?\s*[#:=]?\s*(\d{6,15})(?!\d)/gi;
const PULL = /\/pull\/(\d{1,9})(?!\d)|\b(?:pull request|pull|pr|mr)\s*[#:]?\s*(\d{1,9})(?![\d.])|(?<=[\w.-]\/[\w.-]{1,100}|\s|^)#(\d{1,9})(?!\d)/gi;
const RANGE = /\b(?:between|from|since|versus|vs\.?|compared? (?:to|with|against)|against|relative to)\b/i;

const HELP = "Name one public GitHub repository and one pull request, commit or Actions run, for example owner/repo#123 or owner/repo@1a2b3c4. Or send the test results themselves.";
const only = (values) => (new Set(values).size === 1 ? values[0] : null);

function readRepo(text) {
  const read = (pattern) => [...text.matchAll(pattern)]
    .filter(([, owner, repo]) => !NOT_OWNERS.has(owner.toLowerCase()) && /[A-Za-z0-9]/.test(repo) && !NOT_REPOS.test(`${owner}/${repo}`))
    .map(([, owner, repo]) => `${owner}/${repo.replace(/[.]+$/, "").replace(/\.git$/i, "")}`);
  const linked = read(LINKED);
  const found = linked.length > 0 ? linked : read(PLAIN);
  if (new Set(found.map((name) => name.toLowerCase())).size > 1) throw badInput(`That names more than one repository. ${HELP}`);
  return found[0]?.split("/");
}

// Read one repository and one pull request, commit, comparison or Actions run out of the text.
export function parseTarget(text) {
  const name = readRepo(text);
  if (!name) throw badInput(HELP);
  const [owner, repo] = name;
  const at = (kind, value, more = {}) => ({ kind, owner, repo, value, ...more });

  const compared = text.match(new RegExp(`/compare/${REF}\\.\\.\\.?${REF}`)) ?? text.match(new RegExp(`(?<![\\w.-])${REF}\\.\\.\\.${REF}(?![\\w.-])`));
  if (compared) return at("compare", compared[2].replace(/\.+$/, ""), { before: compared[1].replace(/\.+$/, "") });

  const runs = [...text.matchAll(RUN)].map(([, linked, attempt, plain]) => [linked ?? plain, attempt]);
  if (runs.length > 0) {
    const run = only(runs.map(([id]) => id));
    if (!run) throw badInput(`That names more than one run. ${HELP}`);
    const attempt = runs.map((item) => item[1]).find(Boolean) ?? text.match(/\battempt\s*#?\s*(\d{1,4})\b/i)?.[1];
    return at("run", run, attempt ? { attempt } : {});
  }

  const hashes = [...new Set([...text.replace(LINKED, " ").matchAll(HASH)].map(([hash]) => hash.toLowerCase()))];
  const pulls = [...new Set([...text.matchAll(PULL)].map(([, linked, named, short]) => linked ?? named ?? short))];
  // "commit abc1234 fixes #12" is about the commit, and #12 is the issue.
  const fixed = hashes.length === 1 && pulls.length > 0 && pulls.every((number) => new RegExp(`\\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?|issue|bug|ticket|refs?|see|for)\\s*:?\\s*(?:issue\\s*)?#${number}\\b`, "i").test(text));
  if (fixed) return at("commit", hashes[0]);
  if (pulls.length === 1) return at("pull", pulls[0]);
  if (pulls.length > 1) throw badInput(`That names more than one pull request. ${HELP}`);
  if (hashes.length === 1) return at("commit", hashes[0]);
  if (hashes.length === 2 && RANGE.test(text)) {
    // "B against A" puts the older commit last. "From A to B" and "between A and B" put it first.
    const oldLast = /\b(?:versus|vs\.?|compared? (?:to|with|against)|against|relative to|since)\b/i.test(text.slice(text.toLowerCase().indexOf(hashes[0]), text.toLowerCase().indexOf(hashes[1])));
    const [before, after] = oldLast ? [hashes[1], hashes[0]] : hashes;
    return at("compare", after, { before });
  }
  throw badInput(hashes.length > 1 ? `That names more than one commit. ${HELP}` : HELP);
}
