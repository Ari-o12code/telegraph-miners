import { notFound } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";

const HOST = "sourcify.dev";
const CHAINS = [[/\bbase\b/i, 8453, "Base"], [/arbitrum/i, 42161, "Arbitrum"], [/optimism|\bop mainnet\b/i, 10, "Optimism"], [/polygon|matic/i, 137, "Polygon"], [/\bbsc\b|bnb|binance/i, 56, "BNB Smart Chain"], [/avalanche|avax/i, 43114, "Avalanche"], [/gnosis|xdai/i, 100, "Gnosis"], [/sepolia/i, 11155111, "Sepolia"]];
const LIBRARY = /node_modules|@openzeppelin|\blib\/|solmate|solady/;

async function read(chain, address) {
  const { status, data } = await fetchJson(`https://${HOST}/server/v2/contract/${chain}/${address}?fields=compilation,sources,proxyResolution`, { name: "Sourcify", hosts: [HOST], maxBytes: 3_000_000 });
  return status === 404 || !data?.sources ? null : data;
}

// A contract's published source, its own files first, and the code behind it when it is a proxy.
export async function publishedSource(address, text) {
  const [, chain, chainName] = CHAINS.find(([pattern]) => pattern.test(text)) ?? [null, 1, "Ethereum"];
  const first = await read(chain, address);
  if (!first) throw notFound(`Sourcify has no verified source for ${address} on ${chainName}, so nobody can audit what it does. Treat it as high risk until its source is published.`);
  const behind = first.proxyResolution?.isProxy ? first.proxyResolution.implementations?.[0]?.address : null;
  const data = (behind && /^0x[0-9a-f]{40}$/i.test(behind) && (await read(chain, behind).catch(() => null))) || first;
  const name = data.compilation?.name ?? "the contract";
  const files = Object.entries(data.sources).map(([file, { content }]) => ({ file, content: String(content ?? "") }));
  files.sort((a, b) => LIBRARY.test(a.file) - LIBRARY.test(b.file) || b.content.includes(`contract ${name}`) - a.content.includes(`contract ${name}`));
  const code = files.map(({ content }) => content).join("\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\n\s*\n+/g, "\n");
  return { name, chainName, code, proxy: Boolean(first.proxyResolution?.isProxy), compiler: String(data.compilation?.compilerVersion ?? "").split("+")[0] };
}
