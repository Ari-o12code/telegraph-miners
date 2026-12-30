import { clean } from "../../lib/model.js";
import { edgeCache, fetchJson } from "../../lib/upstream.js";
import { factsBox } from "../search/pages.js";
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

const PERSON = /\b(?:was|is) an? (?:[\w-]+,? (?:and )?){0,5}(?:magnate|businessman|businesswoman|entrepreneur|industrialist|engineer|inventor|politician|investor)\b/i;

// The figures in the page's facts box that change over time.
export function fromBox(box) {
  const field = (pattern) => box.split("; ").map((line) => line.match(/^([^:]+): (.*)$/) ?? []).find(([, name]) => pattern.test(name ?? ""))?.[2] ?? "";
  const tidy = (text) => text.replace(/[{}]+/g, " ").replace(/\s+/g, " ").replace(/^[\s|*]+|[\s|*,]+$/g, "").trim();
  const said = field(/^num employees$/);
  const count = Number(said.match(/\d{1,3}(?:,\d{3})+|\d+/)?.[0].replaceAll(",", ""));
  const year = Number((said.match(/\b20\d\d\b/) ?? field(/^num employees year$/).match(/\b20\d\d\b/))?.[0]) || null;
  const seat = tidy(field(/^(?:headquarters location|hq location|headquarters|location city)$/).split(/[|*]/).find((part) => tidy(part)) ?? "").replace(/\bU\.S\.?(?:A\.?)?$/, "United States").replace(/\bU\.K\.?$/, "United Kingdom");
  const industry = tidy(field(/^industry$/)).split(/\s*[|*]\s*/).filter(Boolean).slice(0, 4).join(", ");
  const chief = field(/^key people$/).split(/[|*]|(?<=\))\s+/).filter((one) => !/\bformer\b/i.test(one)).map((one) => one.match(/^\s*(\p{Lu}[^(,]{3,50}?)\s*(?:\(|,\s*)(?:[^()]*\b)?(?:CEO|chief executive)\b/iu)?.[1]).find(Boolean) ?? null;
  return {
    staff: count > 1 && !(count === year) ? { count, year } : null,
    seat: seat.length > 2 && seat.length <= 90 && !/^remote\b|distributed/i.test(seat) ? seat : null,
    industry: industry.length > 2 && industry.length < 120 ? industry : null, chief,
  };
}

// What Wikipedia says the company does, and its facts box. Empty when its page isn't surely this company's, or takes too long.
export async function whatItDoes(name) {
  const asked = [...new Set([name, bare(name), `${bare(name)} (company)`, `${bare(name)} Inc.`, `${bare(name)} GmbH`])].map((one) => one.replace(/[|[\]{}#<>]/g, " ").trim());
  const query = new URLSearchParams({ action: "query", format: "json", titles: asked.join("|"), prop: "extracts|revisions", explaintext: "1", exintro: "1", exlimit: "5", redirects: "1", rvprop: "content", rvslots: "main", rvsection: "0" });
  try {
    const { data } = await fetchJson(`https://${HOST}/w/api.php?${query}`, { hosts: [HOST], name: "Wikipedia", timeoutMs: 3000, cf: edgeCache(86_400) });
    const own = plain(bare(name));
    const moved = new Set((data?.query?.redirects ?? []).map(({ to }) => to));
    const pages = Object.values(data?.query?.pages ?? {}).filter(({ extract = "" }) => FIRM.test(extract.slice(0, 400)) && !PERSON.test(extract.slice(0, 250))).map((page) => ({ ...page, box: factsBox(page.revisions?.[0]?.slots?.main?.["*"] ?? "") }));
    const page = pages.find(({ title }) => plain(bare(title.replace(/\s*\([^)]*\)$/, ""))) === own) ?? pages.find(({ title, box }) => moved.has(title) && /(?:^|; )(?:industry|num employees|traded as): /.test(box) && plain(box).includes(own));
    return page ? { text: opening(page.extract), ...fromBox(page.box) } : {};
  } catch (error) {
    console.error("wikipedia", error?.message);
    return {};
  }
}
