import { notCovered, unavailable } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";
import { baseScore } from "./cvss3.js";

const HOST = "api.osv.dev";
const MAX_PAGES = 3;
const ECOSYSTEMS = {
  npm: "npm", node: "npm", nodejs: "npm", yarn: "npm", pypi: "PyPI", pip: "PyPI", python: "PyPI", maven: "Maven", java: "Maven", go: "Go", golang: "Go",
  rubygems: "RubyGems", ruby: "RubyGems", gem: "RubyGems", cargo: "crates.io", rust: "crates.io", crate: "crates.io", "crates.io": "crates.io",
  nuget: "NuGet", ".net": "NuGet", packagist: "Packagist", composer: "Packagist", php: "Packagist",
};
const PURL_TYPES = { npm: "npm", pypi: "PyPI", maven: "Maven", golang: "Go", gem: "RubyGems", cargo: "crates.io", nuget: "NuGet", composer: "Packagist" };
// Java packages people name without their group.
const MAVEN_SHORT = {
  log4j: "org.apache.logging.log4j:log4j-core", "log4j-core": "org.apache.logging.log4j:log4j-core", "spring-core": "org.springframework:spring-core",
  "commons-text": "org.apache.commons:commons-text", "struts2-core": "org.apache.struts:struts2-core", "jackson-databind": "com.fasterxml.jackson.core:jackson-databind",
};
const VERSION = "v?(\\d+(?:\\.\\d+)*(?:[-+._]?[0-9A-Za-z][0-9A-Za-z.+-]*)?)";
const NAME = "(@[a-z0-9][\\w.-]*/[\\w.-]+|[A-Za-z0-9][\\w./:-]*[A-Za-z0-9]|[A-Za-z0-9])";

function parsePurl(text) {
  const match = text.match(/\bpkg:([a-z]+)\/([^@\s?#]+)@([^\s?#]+)/i);
  const ecosystem = match && PURL_TYPES[match[1].toLowerCase()];
  if (!ecosystem) return null;
  const path = decodeURIComponent(match[2]);
  const name = ecosystem === "Maven" ? path.replace("/", ":") : path;
  return { ecosystem, name, version: decodeURIComponent(match[3]) };
}

// Read one package and version, or null when the text isn't about a package.
export function parsePackage(input) {
  const text = input.replace(/\s+/g, " ").trim();
  try {
    const purl = parsePurl(text);
    if (purl) return purl;
  } catch {
    return null;
  }
  const words = text.toLowerCase().match(/[a-z.@]+/g) ?? [];
  const named = [...new Set(words.map((word) => word.replace(/\.$/, "")).filter((word) => Object.hasOwn(ECOSYSTEMS, word)).map((word) => ECOSYSTEMS[word]))];
  let rest = text;
  for (const word of Object.keys(ECOSYSTEMS)) rest = rest.replace(new RegExp(`(^|[\\s(,:])${word.replace(".", "\\.")}(?=$|[\\s),:])`, "gi"), "$1 ");
  rest = rest.replace(/\b(the|package|packages|library|dependency|module|version|ver|review|scan|check|audit|security|of|for|in|on|from|is|are|there|known|vulnerabilities|vulnerable|safe|any|does|have|has)\b(?![-@=./:])/gi, " ").replace(/[(),?]/g, " ").replace(/\s+/g, " ").trim();

  let match = rest.match(new RegExp(`^${NAME}\\s?==\\s?${VERSION}$`));
  if (match) return finish("PyPI", match);
  match = rest.match(new RegExp(`^${NAME}@${VERSION}$`));
  if (match) return finish(named[0] ?? "npm", match);
  match = rest.match(new RegExp(`^${NAME}(?:[:\\s])\\s?${VERSION}$`));
  if (!match) return scan(text, named);
  if (named.length > 1) throw notCovered("Name one package registry, for example npm or PyPI.");
  let ecosystem = named[0];
  if (!ecosystem && /^[\w.-]+:[\w.-]+$/.test(match[1])) ecosystem = "Maven";
  if (!ecosystem && Object.hasOwn(MAVEN_SHORT, match[1].toLowerCase())) ecosystem = "Maven";
  if (!ecosystem) throw notCovered(`Say which registry ${match[1]} comes from, for example "npm ${match[1]} ${match[2]}".`);
  return finish(ecosystem, match);
}

const FILLER = /^(?:version|ver|v|at|is|the|in|on|of|and|or|a|an|to|by|for|from|with|package|packages|library|module|dependency|release|cve|port|line|node|python|java|top|than|score|be|are|was|it|under|over|about)$/i;

// Find one name and version inside a longer sentence.
function scan(text, named) {
  const at = (pattern) => [...text.matchAll(new RegExp(pattern, "g"))];
  const start = "(?<![\\w@/.:=-])";
  const end = "(?=[\\s,;)\"'`?!]|[.](?:\\s|$)|$)";
  const plain = "(@[a-z0-9][\\w.-]*/[\\w.-]+|[A-Za-z0-9][\\w./-]*(?::[\\w.-]+)?)";
  const number = "v?(\\d+(?:\\.\\d+)+(?:[-+._]?[0-9A-Za-z]+)*?)";
  const pinned = at(`${start}${plain}(==|@)${number}${end}`).map(([, name, sign, version]) => [sign === "==" ? "PyPI" : named[0] ?? "npm", name, version]);
  const spoken = pinned.length > 0 ? [] : at(`${start}${plain}[\\s:]+(?:\\(?(?:version|ver\\.?|at)\\s+)?${number}${end}`).filter(([, name]) => !FILLER.test(name))
    .map(([, name, version]) => [named[0] ?? (/^[\w.-]+:[\w.-]+$/.test(name) || Object.hasOwn(MAVEN_SHORT, name.toLowerCase()) ? "Maven" : null), name, version]);
  const found = [...new Map([...pinned, ...spoken].map((hit) => [hit.join(" ").toLowerCase(), hit])).values()];
  if (found.length === 0) return null;
  if (found.length > 1) throw notCovered("Ask about one package and version at a time.");
  if (named.length > 1) throw notCovered("Name one package registry, for example npm or PyPI.");
  const [ecosystem, name, version] = found[0];
  if (!ecosystem) throw notCovered(`Say which registry ${name} comes from, for example "npm ${name} ${version}".`);
  return finish(ecosystem, [null, name, version]);
}

function finish(ecosystem, [, rawName, version]) {
  const short = rawName.toLowerCase();
  const name = ecosystem === "Maven" && Object.hasOwn(MAVEN_SHORT, short) ? MAVEN_SHORT[short] : rawName;
  return { ecosystem, name, version };
}

const RANK = { UNKNOWN: 0, LOW: 1, MODERATE: 2, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };
const NAMED = 12;
const LABEL = ["unrated", "low", "medium", "high", "critical"];

function rankOf(entry) {
  if (/^MAL-/.test(entry.id)) return 4;
  const named = RANK[String(entry.database_specific?.severity ?? "").toUpperCase()] ?? 0;
  const scores = (entry.severity ?? []).map(({ score }) => baseScore(score)).filter((score) => score !== null);
  const score = Math.max(-1, ...scores);
  const scored = score >= 9 ? 4 : score >= 7 ? 3 : score >= 4 ? 2 : score > 0 ? 1 : 0;
  return named || scored;
}

// OSV lists one flaw under several ids. Join entries that share an alias.
export function groupFindings(entries) {
  const groups = [];
  for (const entry of entries) {
    if (entry.withdrawn) continue;
    const ids = new Set([entry.id, ...(entry.aliases ?? [])]);
    let merged = { ids, rank: rankOf(entry) };
    for (let i = groups.length - 1; i >= 0; i -= 1) {
      if ([...groups[i].ids].some((id) => merged.ids.has(id))) {
        merged = { ids: new Set([...groups[i].ids, ...merged.ids]), rank: Math.max(groups[i].rank, merged.rank) };
        groups.splice(i, 1);
      }
    }
    groups.push(merged);
  }
  const best = (ids) => [...ids].sort((a, b) => (/^CVE-/.test(b) - /^CVE-/.test(a)) || (/^GHSA-/.test(b) - /^GHSA-/.test(a)) || a.localeCompare(b))[0];
  return groups.map(({ ids, rank }) => ({ id: best(ids), other: [...ids].find((id) => /^GHSA-/.test(id) && id !== best(ids)) ?? null, ids: [...ids], rank })).sort((a, b) => b.rank - a.rank || a.id.localeCompare(b.id));
}

const COUNTED = "(?:\\s+(?:known|open|osv|osv\\.dev|matching|listed))*(?:\\s+(?:advisor(?:y|ies)|vulnerabilit(?:y|ies)|flaws?|findings?|issues?|cves?|ids?|records?))?";
const VERDICT = "secure|safe|clean|pass|fail|insecure|vulnerable|unsafe|needs? (?:changes|work|review|fix(?:es|ing)?)|(?:low|medium|moderate|high|critical)(?: risk)?|approved?|reject(?:ed)?|warn(?:ing)?|block(?:ed)?";
const RULE = new RegExp(`(?<![\\w.@-])(?:(no|none|zero)|(?:between\\s+)?(\\d{1,3})\\s*(?:to|-|\\u2013|and|through)\\s*(\\d{1,3})|(?:at least\\s+)?(\\d{1,3})\\s*(?:or (?:more|above|over)|\\+|and (?:up|above|over))|(at least|more than|over|up to|fewer than|less than)\\s+(\\d{1,3})|(\\d{1,3}))${COUNTED}\\s*(?:=|:|->|=>|\\u2192|means|is|are|gives|makes it|counts as)\\s*["'\\u201c]?(${VERDICT})\\b`, "gi");

// The caller's own rule for the verdict, such as "0 = Secure; 1 to 4 = Needs changes; 5 or more = Insecure".
export function verdictBy(question, count) {
  const steps = [...question.matchAll(RULE)].map(([, none, from, to, least, word, edge, exact, label]) => {
    const size = Number(edge);
    const [low, high] = none ? [0, 0] : from ? [Number(from), Number(to)] : least ? [Number(least), Infinity] : exact ? [Number(exact), Number(exact)]
      : /at least/i.test(word) ? [size, Infinity] : /more|over/i.test(word) ? [size + 1, Infinity] : /up to/i.test(word) ? [0, size] : [0, size - 1];
    return { low, high, label: label[0].toUpperCase() + label.slice(1).toLowerCase() };
  });
  return steps.length > 1 ? steps.find(({ low, high }) => count >= low && count <= high)?.label ?? null : null;
}

export async function reviewPackage({ ecosystem, name, version }, advisory, question = "") {
  const entries = [];
  let token;
  for (let page = 0; ; page += 1) {
    if (page === MAX_PAGES) throw unavailable("OSV.dev has more entries for that package than I can read, so I can't give a count.");
    const { data } = await fetchJson(`https://${HOST}/v1/query`, {
      name: "OSV.dev",
      hosts: [HOST],
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ version, package: { name, ecosystem }, ...(token ? { page_token: token } : {}) }),
      maxBytes: 6_000_000,
    });
    if (!data) throw unavailable("OSV.dev did not answer. Try again shortly.");
    entries.push(...(data.vulns ?? []));
    token = data.next_page_token;
    if (!token) break;
  }
  const found = groupFindings(entries);
  const what = `${name} ${version} (${ecosystem})`;
  const top = found[0]?.rank ?? 0;
  const ruled = verdictBy(question, found.length);
  const verdict = ruled ?? (found.length === 0 ? "Secure" : top >= 3 ? "Insecure" : "Needs changes");
  const records = entries.filter(({ withdrawn }) => !withdrawn).length;
  const summary = found.length === 0
    ? `OSV.dev lists no known vulnerability in ${what}. That covers published advisories only.`
    : `${what} has ${found.length} known ${found.length === 1 ? "vulnerability" : "vulnerabilities"}, ${found.length > 1 ? "most severe first: " : "rated "}${found.slice(0, NAMED).map(({ id, other, rank }) => (found.length > 1 ? `${id} (${[other, LABEL[rank]].filter(Boolean).join(", ")})` : `${LABEL[rank]}: ${id}${other ? ` (${other})` : ""}`)).join(", ")}${found.length > NAMED ? ` and ${found.length - NAMED} more` : ""}.${records > found.length ? ` OSV.dev lists them under ${records} records, since one flaw can have several.` : ""}`;
  const listed = advisory && found.some(({ ids }) => ids.some((id) => id.toUpperCase() === advisory));
  const named = !advisory ? "" : listed ? ` ${advisory} affects this version.` : ` ${advisory} is not listed for this version.`;
  return { kind: "package", verdict, vulnerability_count: found.length, issues: found.slice(0, 50).map(({ id }) => id), advisories: found.slice(0, 50).map(({ id, other }) => other ?? id), ...(advisory ? { advisory, affected: listed } : {}), summary: summary + named, source: "OSV.dev", answer: `${found.length}. ${verdict}. ${summary}${named}${ruled ? ` The verdict follows your rule for ${found.length}.` : ""}` };
}

const DEPS = "api.deps.dev";
const SYSTEMS = { npm: "npm", PyPI: "pypi", Maven: "maven", Go: "go", "crates.io": "cargo", NuGet: "nuget", RubyGems: "rubygems" };
const LIKELY = ["npm", "PyPI", "crates.io", "RubyGems", "NuGet"];

async function versionsOf(ecosystem, name) {
  const { status, data } = await fetchJson(`https://${DEPS}/v3/systems/${SYSTEMS[ecosystem]}/packages/${encodeURIComponent(name)}`, { name: "deps.dev", hosts: [DEPS], maxBytes: 4_000_000 });
  return status === 404 ? [] : data?.versions ?? [];
}

// Fill in the registry or the version that the caller left out.
export async function complete({ ecosystem, name, version }) {
  for (const system of ecosystem ? [ecosystem] : LIKELY) {
    if (!SYSTEMS[system]) return version ? { ecosystem: system, name, version } : null;
    const versions = await versionsOf(system, name);
    const hit = version ? versions.find(({ versionKey }) => versionKey.version === version) : versions.find(({ isDefault }) => isDefault);
    if (hit) return { ecosystem: system, name, version: hit.versionKey.version, ...(version ? {} : { latest: true }) };
  }
  return ecosystem && version ? { ecosystem, name, version } : null;
}

const JOINED = /(?<![\w@/.:-])(@[a-z0-9][\w.-]*\/[\w.-]+|[A-Za-z0-9][\w.-]*(?::[\w.-]+)?)\s*(?:==|@|\s+v?(?=\d+\.)|\s+version\s+)\s*v?(\d+(?:\.\d+)+(?:[-+._]?[0-9A-Za-z]+)*?)(?=[\s,;)"'`?!]|[.](?:\s|$)|$)/g;

// Every package and version in a list or a sentence.
export function listPackages(input) {
  const named = Object.keys(ECOSYSTEMS).find((word) => new RegExp(`(^|[\\s(,:])${word.replace(".", "\\.")}(?=$|[\\s),:.?])`, "i").test(input));
  const found = [...input.matchAll(JOINED)].filter(([, name]) => !FILLER.test(name) && !Object.hasOwn(ECOSYSTEMS, name.toLowerCase()))
    .map(([whole, name, version]) => ({ ecosystem: named ? ECOSYSTEMS[named] : whole.includes("==") ? "PyPI" : name.includes(":") || Object.hasOwn(MAVEN_SHORT, name.toLowerCase()) ? "Maven" : null, name: MAVEN_SHORT[name.toLowerCase()] ?? name, version }));
  return [...new Map(found.map((item) => [`${item.name}@${item.version}`.toLowerCase(), item])).values()];
}

const PINS = /"(@?[\w.-]+(?:\/[\w.-]+)?)"\s*:\s*"[~^]?v?(\d+(?:\.\d+)+[\w.-]*)"/g;
export const jsonPins = (input) => [...input.matchAll(PINS)].filter(([, name]) => name !== "version").map(([, name, version]) => ({ ecosystem: "npm", name, version }));

const NOT_PACKAGES = /^(?:package|library|module|safe|secure|vulnerable|this|any|install|i|add|run|ci|audit|test|publish|registry|repository|token)$/i;
const ONE = "[\"'`]?(@?[a-z0-9][\\w./-]*\\w)[\"'`]?";

// A package asked about with no version, in a short question.
export function namedPackage(input) {
  if (input.length > 200) return null;
  const named = Object.keys(ECOSYSTEMS).find((word) => new RegExp(`(^|[\\s(,:])${word.replace(".", "\\.")}(?=$|[\\s),:.?])`, "i").test(input));
  const kind = "(?:package|library|module|crate|gem)";
  const tries = [`\\b${kind}\\s+${ONE}`, `${ONE}\\s+(?:npm|pypi|python|node|ruby|rust|java|go)?\\s*${kind}\\b`, ...(named ? [`(?:^|[\\s(])${named.replace(".", "\\.")}[\\s:/]+${ONE}`, `${ONE}\\s+(?:on|from|in)\\s+${named.replace(".", "\\.")}`] : [])];
  for (const pattern of tries) {
    for (const [, name] of input.matchAll(new RegExp(pattern, "gi"))) {
      if (!FILLER.test(name) && !NOT_PACKAGES.test(name) && !Object.hasOwn(ECOSYSTEMS, name.toLowerCase())) return { ecosystem: named ? ECOSYSTEMS[named] : null, name };
    }
  }
  return null;
}

const WORST = { Secure: 0, "Needs changes": 1, Insecure: 2 };
export async function reviewPackages(items, advisory, question = "") {
  const done = await Promise.all(items.map((item) => reviewPackage(item, advisory, items.length === 1 ? question : "")));
  if (done.length === 1) return done[0];
  const verdict = done.map((one) => one.verdict).sort((a, b) => WORST[b] - WORST[a])[0];
  const count = done.reduce((sum, one) => sum + one.vulnerability_count, 0);
  const summary = done.map((one) => one.summary).join(" ");
  return { kind: "packages", verdict, vulnerability_count: count, issues: done.flatMap((one) => one.issues).slice(0, 50), summary, source: "OSV.dev", answer: `${verdict}. ${count} known ${count === 1 ? "vulnerability" : "vulnerabilities"} across ${done.length} packages. ${summary}` };
}
