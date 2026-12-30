import { PublicError, notFound, unavailable } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";
import { LATEST, race } from "../chain/rpc.js";
import { TOKENS } from "../supply/tokens.js";

const PRICES = "coins.llama.fi";
const COIN = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const word = (value) => BigInt(value).toString(16).padStart(64, "0");
const call = (to, data) => ["eth_call", [{ to, data }, "latest"]];
const addressIn = (text) => (/^0x0{24}[0-9a-f]{40}$/i.test(text ?? "") ? `0x${text.slice(26).toLowerCase()}` : null);
const tidy = (text) => (typeof text === "string" ? text.replace(/[^\p{L}\p{N}\p{S}\p{P} ]/gu, "").slice(0, 20) : null);

const WRAPPED = { bsc: { WBNB: "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c" }, avalanche: { WAVAX: "0xb31f66aa3c1e785363f0875a1b74e27b85fd66c7" }, polygon: { WPOL: "0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270", WBTC: "0x1bfd67037b42cf73acf2047067bd4f2c47d9bfd6" }, base: { USDT: "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2" } };

// The contracts that list each exchange's pools. v3 names a fee tier, and the Aerodrome kind a stable flag.
const V3 = [100, 500, 3000, 10_000];
const CAKE = [100, 500, 2500, 10_000];
const uniswap = (address) => ({ venue: "uniswap", version: "3", title: "Uniswap v3", address, fees: V3 });
const pancake = { venue: "pancakeswap", version: "3", title: "PancakeSwap v3", address: "0x0bfbcf9fa4f9c56b0f40a671ad40e0805a091865", fees: CAKE };
const pair = (venue, title, address) => ({ venue, version: "2", title, address });
const FACTORIES = {
  ethereum: [uniswap("0x1f98431c8ad98523631ae4a59f267346ea31f984"), pair("uniswap", "Uniswap v2", "0x5c69bee701ef814a2b6a3edd4b1652cb9cc5aa6f"), pair("sushiswap", "SushiSwap v2", "0xc0aee478e3658e2610c5f7a4a2e1777ce9e4f2ac")],
  base: [uniswap("0x33128a8fc17869897dce68ed026d694621f6fdfd"), { venue: "aerodrome", version: "2", title: "Aerodrome", address: "0x420dd381b31aef6683db6b902084cb0ffece40da", stable: true }, { venue: "aerodrome", version: "3", title: "Aerodrome Slipstream", address: "0x5e7bb104d84c7cb9b682aac2f3d509f5f406809a", spacings: [1, 50, 100, 200] }],
  arbitrum: [uniswap("0x1f98431c8ad98523631ae4a59f267346ea31f984"), pancake],
  optimism: [uniswap("0x1f98431c8ad98523631ae4a59f267346ea31f984"), { venue: "velodrome", version: "2", title: "Velodrome", address: "0xf1046053aa5682b4f9a81b5481394da16be5ff5a", stable: true }],
  polygon: [uniswap("0x1f98431c8ad98523631ae4a59f267346ea31f984"), pair("quickswap", "QuickSwap v2", "0x5757371414417b8c6caad45baef941abc7d3ab32")],
  bsc: [pancake, pair("pancakeswap", "PancakeSwap v2", "0xca143ce32fe78f1f7019d7d551a6402fc5350c73"), uniswap("0xdb1d10011ad0ff90774d0c6bb92e5c5c8b4461f7")],
  avalanche: [uniswap("0x740b1c1de25031c31ff4fc9a62f554a55cdc1bad"), pair("traderjoe", "Trader Joe v1", "0x9ad6c38be94206ca50bb0d90783181662f0cfa10")],
};

// A symbol's contract, when only one is known for the chain.
export function contractOf(chain, known, symbol) {
  const own = known[symbol] ?? WRAPPED[chain]?.[symbol];
  if (own) return own.toLowerCase();
  const rows = TOKENS.split("\n").map((line) => line.split("|")).filter(([name, where]) => where === chain && name.toUpperCase() === symbol);
  return new Set(rows.map(([, , address]) => address)).size === 1 ? rows[0][2].toLowerCase() : null;
}

function lookups(chain, [a, b], asked) {
  const places = (FACTORIES[chain] ?? []).filter(({ venue, version }) => (!asked.venue || venue === asked.venue) && (!asked.version || version === asked.version));
  return places.flatMap(({ title, address, fees, stable, spacings }) => {
    const tokens = `${word(a)}${word(b)}`;
    if (fees) return fees.filter((fee) => asked.fee === null || fee === Math.round(asked.fee * 10_000)).map((fee) => ({ title, note: ` ${fee / 10_000}%`, call: call(address, `0x1698ee82${tokens}${word(fee)}`) }));
    if (asked.fee !== null && asked.fee !== 0.3) return [];
    if (stable) return [0, 1].map((flag) => ({ title, note: flag ? " stable" : "", call: call(address, `0x79bc57d5${tokens}${word(flag)}`) }));
    if (spacings) return spacings.map((size) => ({ title, note: "", call: call(address, `0x28af8d0b${tokens}${word(size)}`) }));
    return [{ title, note: "", call: call(address, `0xe6a43905${tokens}`) }];
  });
}

async function priced(network, tokens) {
  const chain = network.dex === "gnosischain" ? "xdai" : network.dex === "avalanche" ? "avax" : network.dex;
  const ids = tokens.map((token) => (token === COIN ? `${chain}:0x0000000000000000000000000000000000000000` : `${chain}:${token}`));
  const { data } = await fetchJson(`https://${PRICES}/prices/current/${ids.join(",")}`, { name: "DefiLlama", hosts: [PRICES], maxBytes: 20_000 });
  const sides = ids.map((id) => data?.coins?.[id]);
  if (!sides.every((side) => side?.price > 0 && Number.isInteger(side.decimals) && !(side.confidence < 0.8))) throw unavailable("DefiLlama has no steady price for that pool's tokens. Try again shortly.");
  return sides;
}

const holding = (token, pool) => (token === COIN ? ["eth_getBalance", [pool, "latest"]] : call(token, `0x70a08231${word(pool)}`));
const figure = (network) => (text) => { if (!/^0x[0-9a-f]{1,64}$/i.test(text ?? "")) throw unavailable(`${network.name} sent an unreadable balance. Try again shortly.`); return BigInt(text); };

// The biggest pool for a pair, asked of the exchanges' own contracts. Null when I don't know them all.
export async function pairOnChain(network, asked) {
  const chain = network.dex;
  if (!network.known || !FACTORIES[chain] || (asked.venue && !FACTORIES[chain].some(({ venue }) => venue === asked.venue))) return null;
  const tokens = asked.tokens.map((symbol) => contractOf(chain, network.tokens, symbol));
  if (tokens.includes(null) || tokens[0] === tokens[1]) return null;
  const wanted = lookups(chain, tokens, asked);
  if (!wanted.length) return null;
  const { found } = await race(network.known, wanted.map((one) => one.call), (results) => ({ found: results.map((text, i) => ({ ...wanted[i], pool: addressIn(text) })).filter(({ pool }) => pool && !/^0x0{40}$/.test(pool)) }));
  if (!found.length) return null;
  const [{ held }, sides] = await Promise.all([race(network.known, found.flatMap(({ pool }) => tokens.map((token) => holding(token, pool))), (results) => ({ held: results.map(figure(network)) })), priced(network, tokens)]);
  const sized = found.map((one, i) => ({ ...one, usd: sides.reduce((sum, { price, decimals }, side) => sum + (Number(held[i * 2 + side]) / 10 ** decimals) * price, 0) })).sort((a, b) => b.usd - a.usd);
  if (!(sized[0].usd > 0)) return null;
  const [best] = sized;
  const at = found.findIndex(({ pool }) => pool === best.pool);
  return { address: best.pool, sides: sides.map(({ decimals }, side) => ({ symbol: asked.tokens[side], held: Number(held[at * 2 + side]) / 10 ** decimals })), title: `${asked.tokens.join(" / ")}${best.note}`, venue: best.title, usd: best.usd, count: sized.filter(({ usd }) => usd > 1000).length };
}

// Any two-token pool, or a Curve pool of up to four, from the balances it holds.
export async function poolOnChain(network, address) {
  const { tokens, code } = await race(network.known, [["eth_getCode", [address, "latest"]]], ([found]) => ({ code: found, tokens: null })).then(async ({ code: found }) => {
    if (found === "0x") throw notFound(`There is no contract at ${address} on ${network.name}, so no pool.`);
    const two = await race(network.known, [call(address, "0x0dfe1681"), call(address, "0xd21220a7")], (results) => ({ list: results.map(addressIn) })).then(({ list }) => (list.includes(null) ? null : list), () => null);
    if (two) return { code: found, tokens: two };
    const coins = await Promise.all([0, 1, 2, 3].map((i) => race(network.known, [call(address, `0xc6610657${word(i)}`)], ([text]) => ({ coin: addressIn(text) })).then(({ coin }) => coin, () => null)));
    const list = coins.slice(0, coins.includes(null) ? coins.indexOf(null) : 4);
    return { code: found, tokens: list.length > 1 ? list : null };
  });
  if (!code || !tokens) throw unavailable(`That contract on ${network.name} isn't a pool I can read. Try again shortly.`);
  const [{ held }, sides] = await Promise.all([race(network.known, [...tokens.map((token) => holding(token, address)), LATEST], (results) => ({ held: results.slice(0, -1).map(figure(network)) })), priced(network, tokens)]);
  const usd = sides.reduce((sum, { price, decimals }, i) => sum + (Number(held[i]) / 10 ** decimals) * price, 0);
  if (!(usd > 0)) throw unavailable("That contract holds none of its tokens, so I can't tell. Try again shortly.");
  return { address, title: sides.map(({ symbol }) => tidy(symbol)).join(" / "), venue: null, usd, sides: sides.map(({ symbol, decimals }, i) => ({ symbol: tidy(symbol), held: Number(held[i]) / 10 ** decimals })) };
}

export const quiet = (error) => { if (!(error instanceof PublicError) || error.status === 404) throw error; return null; };
