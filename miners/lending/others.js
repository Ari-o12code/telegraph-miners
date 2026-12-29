import { notCovered, unavailable } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";

// Projects whose own service publishes the rate. "apr" values are compounded daily into a yearly yield.
const OTHERS = {
  lido: { names: /^(?:lido|steth|wsteth)$/, title: "Lido", symbol: "stETH", accepts: /^(?:W?STETH|W?ETH)$/, chain: "Ethereum", host: "eth-api.lido.fi", path: "/v1/protocol/steth/apr/last", apr: (data) => data?.data?.apr, time: (data) => new Date(data.data.timeUnix * 1000).toISOString() },
  "rocket-pool": { names: /^(?:rocket ?pool|reth)$/, title: "Rocket Pool", symbol: "rETH", accepts: /^(?:RETH|W?ETH)$/, chain: "Ethereum", host: "api.rocketpool.net", path: "/api/mainnet/payload", apr: (data) => data?.stats?.rethAPR ?? data?.rethAPR },
  "ethena-usde": { names: /^(?:ethena(?: usde| susde)?|s?usde)$/, title: "Ethena", symbol: "sUSDe", accepts: /^S?USDE$/, chain: "Ethereum", host: "ethena.fi", path: "/api/yields/protocol-and-staking-yield", apy: (data) => data?.stakingYield?.value, time: (data) => new Date(`${data.stakingYield.lastUpdated} UTC`).toISOString() },
};

export const findOther = (text) => {
  const name = text.toLowerCase().replace(/[-_]+/g, " ").replace(/ (?:finance|protocol|staking|liquid staking|labs)$/, "").replace(/\s+/g, " ").trim();
  return Object.entries(OTHERS).find(([, { names }]) => names.test(name))?.[0] ?? null;
};

export async function otherYield(project, { symbol, chain }) {
  const { title, symbol: token, accepts, chain: home, host, path, apr, apy, time } = OTHERS[project];
  if (!accepts.test(symbol.toUpperCase().replace(/^\$/, ""))) throw notCovered(`For ${title} I read the ${token} yield only.`);
  if (!/eth|mainnet|^1$/i.test(chain)) throw notCovered(`I read ${title}'s yield on ${home} only.`);
  const { data } = await fetchJson(`https://${host}${path}`, { name: title, hosts: [host], timeoutMs: 6000, maxBytes: 100_000 });
  const rate = Number((apr ?? apy)(data));
  if (!Number.isFinite(rate) || rate <= 0 || rate > 200) throw unavailable(`${title} sent a rate I can't read. Try again shortly.`);
  const yearly = apr ? ((1 + rate / 36_500) ** 365 - 1) * 100 : rate;
  const bps = Number((yearly * 100).toFixed(2));
  let as_of = null;
  try {
    as_of = time?.(data) ?? null;
  } catch {
    // The rate still stands without its time.
  }
  return {
    project, symbol: token, chain: home, supply_apy: bps, unit: "basis points", supply_apy_pct: Number(yearly.toFixed(4)), supply_apr_pct: apr ? Number(rate.toFixed(4)) : null, contract: null, block_number: null, as_of, source: `${title}'s own API`,
    answer: `The yearly yield on ${token} from ${title} is ${Number(yearly.toFixed(2))}%, or ${bps} basis points${as_of ? `, updated ${as_of.slice(0, 10)}` : ""}, from ${title}'s own service${apr ? `, which gives a ${rate.toFixed(2)}% rate before compounding` : ""}.`,
  };
}
