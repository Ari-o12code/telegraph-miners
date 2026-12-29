import { notFound } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";
import { reviewCode } from "./code.js";
import { judgeSecurity } from "./judge.js";

const SOURCIFY = "sourcify.dev";
const SCORECARD = "api.securityscorecards.dev";
const OSV = "api.osv.dev";
const CHAINS = [[/\bbase\b/i, 8453, "Base"], [/arbitrum/i, 42161, "Arbitrum"], [/optimism|\bop mainnet\b/i, 10, "Optimism"], [/polygon|matic/i, 137, "Polygon"], [/\bbsc\b|bnb|binance/i, 56, "BNB Smart Chain"], [/avalanche|avax/i, 43114, "Avalanche"], [/gnosis|xdai/i, 100, "Gnosis"], [/sepolia/i, 11155111, "Sepolia"]];
const SOURCE_CHARS = 14_000;

// A contract's published source, read from Sourcify and then judged.
export async function reviewContract(address, text, ai) {
  const [, chain, chainName] = CHAINS.find(([pattern]) => pattern.test(text)) ?? [null, 1, "Ethereum"];
  const { status, data } = await fetchJson(`https://${SOURCIFY}/server/v2/contract/${chain}/${address}?fields=compilation,sources,proxyResolution`, { name: "Sourcify", hosts: [SOURCIFY], maxBytes: 3_000_000 });
  if (status === 404 || !data?.sources) throw notFound(`Sourcify has no verified source for ${address} on ${chainName}, so nobody can review what it does. Treat it as unsafe until its source is published.`);
  const target = data.compilation?.name ?? "the contract";
  const files = Object.entries(data.sources).map(([file, { content }]) => ({ file, content: String(content ?? "") }));
  // Its own files first, then the libraries it imports.
  files.sort((a, b) => /node_modules|@openzeppelin|lib\//.test(a.file) - /node_modules|@openzeppelin|lib\//.test(b.file) || b.content.includes(`contract ${target}`) - a.content.includes(`contract ${target}`));
  const source = files.map(({ content }) => content).join("\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\n\s*\n+/g, "\n");
  const about = `${target} at ${address} on ${chainName}`;
  const known = reviewCode(source);
  const found = ai ? await judgeSecurity(ai, source.slice(0, SOURCE_CHARS), { kind: "contract", about: `Smart contract ${about}. Judge its own logic and who controls it.`, known: known.issues.join(", ") }).catch(() => null) : null;
  const result = found ?? { ...known, kind: "contract" };
  const proxy = data.proxyResolution?.isProxy ? " It is a proxy, so its owner can change the code behind it." : "";
  const cut = source.length > SOURCE_CHARS && found ? ` I read the first ${SOURCE_CHARS.toLocaleString("en-US")} characters of its source.` : "";
  return { ...result, source: `Sourcify, ${result.source}`, answer: `${about}: ${result.answer}${proxy}${cut}` };
}

// A public repository's own security record from OpenSSF Scorecard.
export async function reviewRepository(host, path) {
  const { status, data } = await fetchJson(`https://${SCORECARD}/projects/${host}/${path}`, { name: "OpenSSF Scorecard", hosts: [SCORECARD] });
  if (status === 404 || !Array.isArray(data?.checks)) throw notFound(`OpenSSF Scorecard has no record for ${host}/${path}. Send a package and version, or the code to check.`);
  const of = (name) => data.checks.find((check) => check.name === name);
  const open = Number(of("Vulnerabilities")?.reason?.match(/^(\d+) existing/)?.[1] ?? 0);
  const weak = data.checks.filter(({ name, score }) => score >= 0 && score <= 3 && ["Dangerous-Workflow", "Token-Permissions", "Branch-Protection", "Code-Review", "Binary-Artifacts", "Maintained", "Security-Policy", "Pinned-Dependencies"].includes(name)).map(({ name }) => name);
  const verdict = open > 0 && of("Dangerous-Workflow")?.score === 0 ? "Insecure" : open > 0 || weak.length > 0 || data.score < 7 ? "Needs changes" : "Secure";
  const summary = `OpenSSF Scorecard gives ${host}/${path} ${data.score} out of 10 (${String(data.date).slice(0, 10)}). It lists ${open} open known ${open === 1 ? "vulnerability" : "vulnerabilities"}${weak.length > 0 ? ` and low marks for ${weak.join(", ")}` : ""}. That rates the project's practices, and nobody read its code for this.`;
  return { kind: "repository", verdict, vulnerability_count: open, issues: weak, summary, source: "OpenSSF Scorecard", answer: `${verdict}. ${summary}` };
}

// One advisory on its own: what it is and what fixes it.
export async function reviewAdvisory(id) {
  const { status, data } = await fetchJson(`https://${OSV}/v1/vulns/${id}`, { name: "OSV.dev", hosts: [OSV], maxBytes: 3_000_000 });
  if (status === 404 || !data?.id) throw notFound(`OSV.dev has no entry for ${id}.`);
  const packages = [...new Set((data.affected ?? []).map(({ package: item }) => (item ? `${item.name} (${item.ecosystem})` : null)).filter(Boolean))].slice(0, 3);
  const fixed = [...new Set((data.affected ?? []).flatMap(({ ranges }) => ranges ?? []).filter(({ type }) => type !== "GIT").flatMap(({ events }) => events ?? []).map((event) => event.fixed).filter(Boolean))].slice(0, 3);
  const title = String(data.summary ?? data.details ?? "").replace(/\s+/g, " ").slice(0, 200);
  const summary = `${id}${title ? `: ${title}` : ""}.${packages.length > 0 ? ` It affects ${packages.join(", ")}${fixed.length > 0 ? `, and is fixed in ${fixed.join(", ")}` : ""}.` : ""}`.replace(/\.\./g, ".");
  return { kind: "advisory", verdict: "Insecure", vulnerability_count: 1, issues: [id], summary, source: "OSV.dev", answer: `Insecure for versions it affects. ${summary}` };
}
