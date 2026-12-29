import { clean } from "../../lib/model.js";
import { edgeCache, fetchJson } from "../../lib/upstream.js";
import { bare, plain } from "./find.js";

const HOST = "en.wikipedia.org";
const FIRM = /\b(?:compan(?:y|ies)|corporation|business|conglomerate|manufacturer|firm|bank|insurer|airline|retailer|chain|provider|operator|brand|group|agency|organi[sz]ation|multinational|subsidiary|producer|supplier|platform)\b/i;

// The first sentences of a page, up to a length, with no pronunciation or other names in brackets.
export function opening(text, max = 420) {
  const lines = clean(text.replace(/\s*\([^()]*\)/g, ""), 3000).replace(/\s*[\u2013-\u2015]\s*/g, ", ").replace(/\s+([,.])/g, "$1").split(/(?<=[a-z0-9)"][.!?])\s+(?=[A-Z])/);
  let said = "";
  for (const line of lines.slice(0, 3)) { if (said && said.length + line.length > max) break; said = `${said} ${line}`.trim(); }
  return said.length > 700 ? "" : said;
}

// What Wikipedia says the company does. Empty when its page isn't surely this company's, or takes too long.
export async function whatItDoes(name) {
  const titles = [...new Set([name, bare(name), `${bare(name)} (company)`, `${bare(name)} Inc.`])].map((one) => one.replace(/[|[\]{}#<>]/g, " ").trim()).join("|");
  const query = new URLSearchParams({ action: "query", format: "json", titles, prop: "extracts", explaintext: "1", exintro: "1", exlimit: "4", redirects: "1" });
  try {
    const { data } = await fetchJson(`https://${HOST}/w/api.php?${query}`, { hosts: [HOST], name: "Wikipedia", timeoutMs: 3000, cf: edgeCache(7 * 86_400) });
    const own = plain(bare(name));
    const page = Object.values(data?.query?.pages ?? {}).find(({ title, extract = "" }) => plain(bare(title.replace(/\s*\([^)]*\)$/, ""))) === own && FIRM.test(extract.slice(0, 400)));
    return page ? opening(page.extract) : "";
  } catch (error) {
    console.error("wikipedia", error?.message);
    return "";
  }
}
