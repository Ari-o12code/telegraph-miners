import { edgeCache, fetchJson } from "../../lib/upstream.js";
import { clean } from "../../lib/model.js";

const HOST = "en.wikipedia.org";

// The openings of the encyclopedia pages nearest to a question.
export async function lookUp(question) {
  const words = question.replace(/["']/g, " ").replace(/\b(?:what|who|when|where|which|why|how|is|are|was|were|did|does|do|the|a|an|of|in|on|to|please|tell|me|explain|many|much)\b/gi, " ").replace(/[^\p{L}\p{N} -]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  if (words.length < 3) return [];
  const query = new URLSearchParams({ action: "query", format: "json", generator: "search", gsrsearch: words, gsrlimit: "3", prop: "extracts", explaintext: "1", exintro: "1", exlimit: "3", redirects: "1" });
  const { data } = await fetchJson(`https://${HOST}/w/api.php?${query}`, { hosts: [HOST], name: "Wikipedia", timeoutMs: 6000, cf: edgeCache(86_400) });
  return Object.values(data?.query?.pages ?? {}).sort((a, b) => a.index - b.index).map(({ title, extract }) => ({ title: clean(title, 100), text: clean(extract, 1100) })).filter(({ text }) => text.length > 40);
}
