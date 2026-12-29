import { badInput, notFound } from "../../lib/errors.js";
import { fetchText } from "../../lib/upstream.js";

const RAW = "raw.githubusercontent.com";
const DIFFS = "patch-diff.githubusercontent.com";
const NAME = "[\\w.-]+";
const LINK = new RegExp(`https?://(?:www\\.)?github\\.com/(${NAME})/(${NAME})/(?:pull/(\\d+)|commit/([0-9a-f]{7,40})|blob/([^\\s?#]+))|https?://raw\\.githubusercontent\\.com/([^\\s?#]+)`, "i");

export const linked = (text) => LINK.test(text);

// The change or file behind a GitHub link, as text.
export async function readLink(text, max = 13_000) {
  const [link, owner, repo, pull, commit, blob, raw] = text.match(LINK);
  const change = pull ? `/raw/${owner}/${repo}/pull/${pull}.diff` : commit ? null : undefined;
  const target = change ? `https://${DIFFS}${change}` : commit ? `https://github.com/${owner}/${repo}/commit/${commit}.diff` : `https://${RAW}/${raw ?? `${owner}/${repo}/${blob}`}`;
  const { status, text: body } = await fetchText(target, { hosts: [RAW, DIFFS, "github.com"], name: "GitHub", timeoutMs: 12_000, maxBytes: 400_000, head: true });
  if (status === 404) throw notFound(`GitHub has nothing public at ${link}.`);
  if (/[\u0000]/.test(body.slice(0, 2000))) throw badInput("That file isn't text, so there is no code to review.");
  return { link, code: body.slice(0, max), cut: body.length > max };
}
