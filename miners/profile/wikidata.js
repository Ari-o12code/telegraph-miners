import { badInput, notFound, unavailable } from "../../lib/errors.js";
import { whatItDoes } from "./about.js";
import { bare, fromTable, plain, SIZE } from "./find.js";
import { fromRegister } from "./register.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";

const HOST = "www.wikidata.org";
const DAY = 86_400;
// Kinds of thing that are businesses or other employers.
const BUSINESS = /\b(?:compan(?:y|ies)|corporation|business|enterprise|conglomerate|manufacturer|firm|bank|insurer|airline|retailer|chain|startup|developer|publisher|provider|operator|brand|carrier|supermarket|agency|consultancy|brewery|maker|producer|marketplace|exchange|group|fintech|subsidiary|multinational|organi[sz]ation|institution|platform|broker|builder|distributor|studio|utility|telecom\w*|contractor|vendor|processor|software|e-commerce)\b/i;
const NOT_ONE = /\b(?:musical group|(?:rock|pop|metal|punk|folk|girl|boy) (?:band|group)|band|orchestra|family name|given name|surname|film|song|album|village|town in|river|species|genus|footballer|politician|person|library|certification|article|building|episode|novel|ship|asteroid|team|esports|protocol|book)\b/i;
const ask = (query, seconds = DAY) => whenFree(() => fetchJson(`https://${HOST}/w/api.php?${new URLSearchParams({ format: "json", maxlag: "8", ...query })}`, { hosts: [HOST], name: "Wikidata", timeoutMs: 9000, maxBytes: 8_000_000, cf: edgeCache(seconds) }).then(({ data }) => {
  if (data?.error) throw unavailable("Wikidata is busy. Try again shortly.");
  return data;
}), [1000, 3000, 6000]);

// The company or web domain a question is about.
export function readAsk(given) {
  const text = given.replace(/\s+/g, " ").trim();
  if (text.length < 2) throw badInput("Name a company or its web domain, such as Siemens or stripe.com.");
  const domain = text.match(/(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9-]+\.)+[a-z]{2,12})(?:[/?#]\S*)?(?![a-z0-9@])/i)?.[1]?.toLowerCase();
  if (domain && !/^(?:inc|co|corp|ltd|s\.a|n\.v|b\.v|s\.p\.a)\.?$/i.test(domain) && !/@/.test(text.split(domain)[0].slice(-1))) return { domain, name: domain.split(".").slice(0, -1).filter((part) => !/^(?:co|com|org|net|www|about|corporate)$/.test(part)).at(-1) };
  const quoted = text.match(/["“']([^"”']{2,60})["”']/)?.[1];
  if (quoted) return { domain: null, name: quoted };
  if (text.split(" ").length <= 5 && !/[?]|\b(?:what|who|how|where|which|enrich|find|give|look)\b/i.test(text)) return { domain: null, name: text };
  const asked = text.match(/\b(?:about|for|on|of|at|does|is|are|by|company|firm|identify|enrich|profile|enrichment)\s+((?:the\s+)?[A-Z0-9][\w&.'’-]*(?:\s+(?:&|of|and|the|de)?\s*[A-Z0-9][\w&.'’-]*){0,4})/)?.[1] ?? text.match(/(?:^|\s)((?!What|Who|How|Where|Which|Enrich|Find|Give|Look|Is|Are|Does|Provide|Return|Get|Please|Tell)[A-Z][\w&.'’-]*(?:\s+(?:&\s+)?[A-Z][\w&.'’-]*){0,4})/)?.[1];
  if (!asked) throw badInput("Name a company or its web domain, such as Siemens or stripe.com.");
  return { domain: null, name: asked.replace(/['’]s$/, "").replace(/[.,]$/, "") };
}

const best = (claims = []) => {
  const good = claims.filter(({ rank, mainsnak, qualifiers }) => rank !== "deprecated" && mainsnak.snaktype === "value" && !qualifiers?.P582);
  const first = good.filter(({ rank }) => rank === "preferred");
  return first.length ? first : good;
};
const values = (claims) => best(claims).map(({ mainsnak }) => mainsnak.datavalue.value);
const hostOf = (link) => { try { return new URL(link).hostname.replace(/^www\./, ""); } catch { return null; } };
const yearOf = ({ qualifiers }) => qualifiers?.P585?.[0]?.datavalue?.value?.time?.slice(1, 11) ?? "";

export function headcount(claims) {
  const rows = best(claims).filter(({ mainsnak }) => Number(mainsnak.datavalue.value.amount) > 0).sort((a, b) => yearOf(b).localeCompare(yearOf(a)));
  return rows[0] ? { count: Number(rows[0].mainsnak.datavalue.value.amount), year: Number(yearOf(rows[0]).slice(0, 4)) || null } : null;
}

async function candidates({ name, domain }) {
  const ids = [];
  if (domain) {
    const sites = [`https://www.${domain}/`, `https://www.${domain}`, `https://${domain}/`, `https://${domain}`, `http://www.${domain}/`, `http://www.${domain}`, `http://${domain}/`, `https://www.${domain}/en`, `https://www.${domain}/en/`].map((site) => `P856=${site}`).join("|");
    const found = await ask({ action: "query", list: "search", srsearch: `haswbstatement:${sites}`, srlimit: "8" });
    ids.push(...(found?.query?.search ?? []).map(({ title }) => title));
  }
  const names = [...new Set([name, bare(name)])].filter((one) => one?.length > 1);
  const lists = await Promise.all(names.map((one) => ask({ action: "wbsearchentities", search: one, language: "en", limit: "15" })));
  const named = lists.flatMap((list) => list?.search ?? []);
  const likely = named.filter(({ description = "" }) => !NOT_ONE.test(description)).sort((a, b) => (BUSINESS.test(b.description ?? "") ? 1 : 0) - (BUSINESS.test(a.description ?? "") ? 1 : 0));
  return [...new Set([...ids, ...likely.map(({ id }) => id)])].filter((id) => /^Q\d+$/.test(id)).slice(0, 12);
}

export async function findCompany(asked) {
  const ids = await candidates(asked);
  if (!ids.length) return null;
  const { entities = {} } = await ask({ action: "wbgetentities", ids: ids.join("|"), props: "claims|labels|descriptions|aliases|sitelinks", languages: "en|mul" });
  const wanted = plain(bare(asked.name));
  const scored = ids.map((id, order) => {
    const one = entities[id];
    const claims = one?.claims ?? {};
    const label = one?.labels?.en?.value ?? one?.labels?.mul?.value;
    if (!label) return null;
    const about = one.descriptions?.en?.value ?? "";
    const names = [label, ...(one.aliases?.en ?? []).map(({ value }) => value), ...(one.aliases?.mul ?? []).map(({ value }) => value)].map((text) => plain(bare(text)));
    const sites = values(claims.P856).map(hostOf);
    const facts = ["P1128", "P452", "P159", "P856", "P414", "P169"].filter((key) => claims[key]).length;
    if (claims.P21 || claims.P625 && !claims.P452 && !claims.P1128) return null;
    const score = (asked.domain && sites.some((site) => site === asked.domain || site?.endsWith(`.${asked.domain}`)) ? 12 : 0) + (names.includes(wanted) ? 6 : names.some((text) => text.startsWith(`${wanted} `)) ? 2 : -6) + (BUSINESS.test(about) ? 3 : 0) + facts + Math.min(4, Math.log10(1 + Object.keys(one.sitelinks ?? {}).length) * 2.4) - (claims.P576 ? 3 : 0) - order * 0.05;
    return { id, label, about, claims, sites, score, facts };
  }).filter((one) => one && one.facts > 0 && one.score > 3).sort((a, b) => b.score - a.score);
  return scored[0] ?? null;
}

const word = (text, max = 80) => String(text ?? "").replace(/[\u0000-\u001f<>]+/g, " ").replace(/\s*[\u2013-\u2015]\s*/g, ", ").trim().slice(0, max);

export async function profile({ company, question = "" }) {
  const asked = readAsk(company);
  let listed = fromTable(asked);
  if (!listed && question && !asked.domain) try { listed = fromTable(readAsk(question)); } catch { /* the question names no company */ }
  if (listed) return tell({ ...listed, domain: asked.domain && listed.sites.includes(asked.domain) ? asked.domain : listed.sites[0] ?? asked.domain, source: "Wikidata and Wikipedia" });
  // The register is asked at the same time, since Wikidata can be slow to answer.
  const register = asked.domain ? Promise.resolve(null) : fromRegister(asked.name, company, question).catch(() => null);
  let found;
  try {
    found = await findCompany(asked);
  } catch (error) {
    if (error.status !== 503) throw error;
    const recorded = await register;
    if (recorded) return recorded;
    throw notFound(`I found no company called ${word(asked.domain ?? asked.name, 60)} among the ${SIZE.toLocaleString("en")} I hold, and Wikidata is too busy to search further right now.`);
  }
  if (!found && question) found = await findCompany(readAsk(question)).catch(() => null);
  const recorded = found ? null : await register;
  if (recorded) return recorded;
  if (!found) throw notFound(`I found no company called ${word(asked.domain ?? asked.name, 60)} in Wikidata.`);
  const { claims } = found;
  const idsOf = (key, count) => values(claims[key]).map(({ id }) => id).filter(Boolean).slice(0, count);
  const places = best(claims.P159).slice(0, 1);
  const wanted = { industry: idsOf("P452", 4), city: places.map(({ mainsnak }) => mainsnak.datavalue.value.id), country: [...places.flatMap(({ qualifiers }) => (qualifiers?.P17 ?? []).map(({ datavalue }) => datavalue?.value?.id)), ...idsOf("P17", 1)].filter(Boolean).slice(0, 1), region: places.flatMap(({ qualifiers }) => (qualifiers?.P131 ?? []).map(({ datavalue }) => datavalue?.value?.id)).filter(Boolean).slice(0, 1), chief: idsOf("P169", 1), parent: idsOf("P749", 1) };
  const all = [...new Set(Object.values(wanted).flat())];
  const names = all.length ? (await ask({ action: "wbgetentities", ids: all.join("|"), props: "labels", languages: "en|mul" })).entities ?? {} : {};
  const say = (key) => wanted[key].map((id) => word(names[id]?.labels?.en?.value ?? names[id]?.labels?.mul?.value, 60)).filter(Boolean);
  const staff = headcount(claims.P1128);
  const domain = (asked.domain && found.sites.includes(asked.domain) ? asked.domain : found.sites[0]) ?? asked.domain ?? null;
  const seat = [...say("city"), ...say("region"), ...say("country")].filter((part, at, list) => list.indexOf(part) === at).join(", ");
  return tell({ name: word(found.label), about: word(found.about, 160), domain, staff, industry: say("industry").join(", ") || null, seat: seat || null, founded: Number(values(claims.P571)[0]?.time?.slice(1, 5)) || null, chief: say("chief")[0], parent: say("parent")[0], source: "Wikidata" });
}

const article = (text) => (/^(?:the|a|an) /i.test(text) ? "" : /^(?:[aio]|e(?!uropean)|u(?!s\b|\.s|k\b|n[ik]))/i.test(text) ? "an " : "a ");

// The figures come first, since a reader wants those before the description.
async function tell({ name, about, domain = null, founded, parent, source, ...held }) {
  const page = await whatItDoes(name);
  // The page's own box is newer for what changes: staff, seat and chief.
  const staff = page.staff && (!held.staff || (page.staff.year ?? 0) >= (held.staff.year ?? 0)) ? page.staff : held.staff;
  const [seat, chief, industry] = [page.seat ?? held.seat, page.chief ?? held.chief, held.industry || page.industry];
  const detail = page.text;
  const facts = [
    industry && `Industry: ${industry}`, seat && `Headquarters: ${seat}`, staff && `Employees: ${staff.count.toLocaleString("en-US")}${staff.year ? ` (${staff.year})` : ""}`, domain && `Website: ${domain}`, founded && `Founded: ${founded}`, chief && `Chief executive: ${chief}`, parent && `Parent: ${parent}`,
  ].filter(Boolean);
  const missing = [!staff && "employee count", !industry && "industry", !seat && "headquarters"].filter(Boolean);
  return {
    company: name, domain, employee_count: staff?.count ?? null, employees_as_of: staff?.year ?? null, industry, headquarters: seat, founded, chief_executive: chief ?? null, parent: parent ?? null, description: about || null, source,
    answer: `${name} is ${about ? `${article(about)}${about.replace(/\.$/, "")}` : "a company"}. ${facts.join(". ")}.${missing.length ? ` I found no ${missing.join(" or ")} for it.` : ""}${detail ? ` In more detail: ${detail}` : ""}`,
  };
}
