import { notCovered, notFound, unavailable } from "../../lib/errors.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";
import { parseToken } from "../supply/count.js";

const GECKO = "api.geckoterminal.com";
const NETWORK = { 1: ["eth", "Ethereum"], 8453: ["base", "Base"], 42161: ["arbitrum", "Arbitrum One"], 10: ["optimism", "OP Mainnet"], 137: ["polygon_pos", "Polygon"], 56: ["bsc", "BNB Smart Chain"], 43114: ["avax", "Avalanche C-Chain"], 100: ["xdai", "Gnosis Chain"], solana: ["solana", "Solana"] };
const PLORER = { 1: "api.ethplorer.io", 56: "api.binplorer.com" };
const TRONSCAN = "apilist.tronscanapi.com";
const TRON = { USDT: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", USDC: "TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8", USDD: "TXDk8mbtRbXeYuMNS83CfKPaYYT8XWv9Hz", WTRX: "TNUC9Qb1rRpS5CbWLmNMxXBjyFoydXjWFR", JST: "TCFLL5dx5ZJdKnWuesXxi1VPwjLVmWZZy9", SUN: "TSSMHYeV2uE9qYH95DqyoCuNCzEL1NvU3S", BTT: "TAFjULxiVgT4qWk6UZwjqwZXTSaGaqnVp4", TUSD: "TUpMhErZL2fhh4sVNULAbNKLokS4GjC1F4" };
const count = (value) => (Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null);

async function fromGecko(key, address) {
  const { status, data } = await whenFree(() => fetchJson(`https://${GECKO}/api/v2/networks/${NETWORK[key][0]}/tokens/${address}/info`, { hosts: [GECKO], name: "GeckoTerminal", timeoutMs: 8000, cf: edgeCache(300) }), [2000, 5000, 9000]);
  const one = data?.data?.attributes;
  if (status === 404 || !one) return null;
  return { holders: count(one.holders?.count), top10: Number(one.holders?.distribution_percentage?.top_10) || null, at: one.holders?.last_updated ?? null, symbol: one.symbol, name: one.name, source: "GeckoTerminal" };
}

async function fromPlorer(key, address) {
  const host = PLORER[key];
  if (!host) return null;
  const { data } = await fetchJson(`https://${host}/getTokenInfo/${address}?apiKey=freekey`, { hosts: [host], name: "Ethplorer", missing: [400, 404], timeoutMs: 8000, cf: edgeCache(300) });
  return data ? { holders: count(data.holdersCount), top10: null, at: data.lastUpdated ? new Date(data.lastUpdated * 1000).toISOString() : null, symbol: data.symbol, name: data.name, source: key === 1 ? "Ethplorer" : "Binplorer" } : null;
}

async function fromTron(address) {
  const { data } = await fetchJson(`https://${TRONSCAN}/api/token_trc20?contract=${address}`, { hosts: [TRONSCAN], name: "Tronscan", timeoutMs: 8000, cf: edgeCache(300) });
  const one = data?.trc20_tokens?.[0];
  return one ? { holders: count(one.holders_count), top10: null, at: null, symbol: one.symbol, name: one.name, source: "Tronscan" } : null;
}

const word = (text, max = 40) => String(text ?? "").replace(/[^\p{L}\p{N} .$+₮-]/gu, "").trim().slice(0, max);

export async function holderCount({ token, chain = "", question = "" }, now = Date.now()) {
  const asked = chain && !token.toLowerCase().includes(chain.toLowerCase()) ? `${token} on ${chain}` : token;
  const tron = asked.match(/(?<![A-Za-z0-9])T[1-9A-HJ-NP-Za-km-z]{33}(?![A-Za-z0-9])/)?.[0] ?? (/\b(?:tron|trc-?20)\b/i.test(`${asked} ${question}`) ? TRON[Object.keys(TRON).find((symbol) => new RegExp(`\\b${symbol}\\b`, "i").test(asked)) ?? (/\btether\b/i.test(asked) ? "USDT" : "")] : null);
  let found;
  let where = "Tron";
  let address = tron;
  if (tron) found = await fromTron(tron);
  else {
    const wanted = parseToken(asked.replace(/\b(?:ERC|BEP)-?20\b/gi, " "));
    address = wanted.address;
    if (!address) throw notCovered(`${wanted.symbol} is a chain's own coin, with no token contract to count holders of.`);
    const keys = wanted.chain === "solana" ? ["solana"] : wanted.chain ? [wanted.chain.id] : [1, 8453, 56, 42161, 137, 10, 43114];
    for (const key of keys) {
      if (!NETWORK[key]) throw notCovered(`I can't count holders on ${wanted.chain?.name ?? key}.`);
      let down = null;
      for (const read of [fromPlorer, fromGecko]) {
        found = await read(key, address).catch((error) => { down = error; return null; });
        if (found?.holders) break;
      }
      where = NETWORK[key][1];
      if (found) break;
      if (down) throw down;
    }
  }
  if (!found) throw notFound(`I found no holder count for ${address}${where ? ` on ${where}` : ""}.`);
  if (!found.holders) throw unavailable(`${found.source} has no holder count for that token right now.`);
  const symbol = word(found.symbol, 16) || "the token";
  const at = found.at && Number.isFinite(Date.parse(found.at)) ? new Date(found.at).toISOString() : new Date(now).toISOString();
  const said = found.holders.toLocaleString("en-US");
  return {
    token: address, chain: where, holders_count: found.holders, token_symbol: symbol, token_name: word(found.name, 60), top_10_pct: found.top10, as_of: at, source: found.source,
    answer: `${said} addresses hold ${symbol} on ${where}, counted by ${found.source} at ${at.slice(0, 16).replace("T", " ")} UTC.${found.top10 ? ` The ten largest hold ${found.top10.toFixed(1)}% of it.` : ""} The contract is ${address}, and this counts ${where} only.`,
  };
}
