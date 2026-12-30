import { unavailable } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";
import { CHAINS } from "../chain/chains.js";
import { readSymbol } from "../chain/reads.js";

// Trades read straight from a pool's own event logs, through a node that serves them.
const PANCAKE = "0x0bfbcf9fa4f9c56b0f40a671ad40e0805a091865";
const UNISWAP = "0x1f98431c8ad98523631ae4a59f267346ea31f984";
export const MARKETS = {
  ethereum: { nodes: [{ host: "ethereum-rpc.publicnode.com" }, { host: "eth-mainnet.public.blastapi.io", logs: false }, { host: "rpc.mevblocker.io", batch: 5 }, { host: "gateway.tenderly.co", path: "/public/mainnet", batch: 5, logs: 1000 }], seconds: 12, reach: 7000, wide: [UNISWAP, PANCAKE], narrow: ["0x5c69bee701ef814a2b6a3edd4b1652cb9cc5aa6f"], coin: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2" },
  base: { nodes: [{ host: "base-rpc.publicnode.com" }, { host: "base.gateway.tenderly.co" }, { host: "base-mainnet.public.blastapi.io", logs: false }, { host: "mainnet.base.org", logs: false }], seconds: 2, reach: 9000, wide: ["0x33128a8fc17869897dce68ed026d694621f6fdfd", PANCAKE], narrow: ["0x8909dc15e40173ff4699343b6eb8132c65e18ec6"], coin: "0x4200000000000000000000000000000000000006" },
  bsc: { nodes: [{ host: "bsc-rpc.publicnode.com" }, { host: "bsc-mainnet.public.blastapi.io", logs: false }], seconds: 0.45, reach: 9000, wide: [PANCAKE, "0xdb1d10011ad0ff90774d0c6bb92e5c5c8b4461f7"], narrow: ["0xca143ce32fe78f1f7019d7d551a6402fc5350c73"], coin: "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c" },
  polygon: { nodes: [{ host: "polygon-bor-rpc.publicnode.com" }, { host: "polygon.gateway.tenderly.co" }], seconds: 2, reach: 9000, wide: [UNISWAP], narrow: ["0x9e5a52f57b3038f1b8eee45f28b3c1967e22799c"], coin: null },
  arbitrum: { nodes: [{ host: "arb1.arbitrum.io", path: "/rpc" }, { host: "arbitrum-one.public.blastapi.io", batch: 10, logs: false }], seconds: 0.25, reach: 9000, wide: [UNISWAP, PANCAKE], narrow: ["0xf1d7cc64fb4452f05c498126312ebe29f30fbcf9"], coin: "0x82af49447d8a07e3bd95bd0d56f35241523fbab1" },
  optimism: { nodes: [{ host: "optimism-rpc.publicnode.com" }, { host: "optimism.gateway.tenderly.co" }, { host: "mainnet.optimism.io", batch: 10 }], seconds: 2, reach: 9000, wide: [UNISWAP], narrow: ["0x0c3c1c532f1e39edf36be9fe0be1410313e074bf"], coin: "0x4200000000000000000000000000000000000006" },
};
const SWAP3 = ["0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67", "0x19b47279256b2a23a1665c810c8d55a1758940ee09377d4f8d26497a3577dc83"];
const SWAP2 = "0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822";
const MOVED = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const STABLE = /^(?:USDC|USDT|DAI|USDBC|USDC\.E|USDT0|BUSD|FDUSD|USD1|USDE)$/;
const COIN = /^(?:WETH|WBNB)$/;
const pad = (value) => (typeof value === "string" ? value.slice(2).toLowerCase() : value.toString(16)).padStart(64, "0");
const word = (data, i) => BigInt(`0x${data.slice(2 + i * 64, 66 + i * 64) || "0"}`);
const signed = (value) => (value >> 255n ? value - (1n << 256n) : value);
const place = (result) => (result?.length >= 66 && BigInt(result.slice(0, 66)) !== 0n ? `0x${result.slice(26, 66)}` : null);

const REFUSED = /revert|execution|invalid opcode|out of gas|stack|no data/i;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function askNode({ host, path = "" }, name, calls, maxBytes) {
  const body = JSON.stringify(calls.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params })));
  const { data } = await fetchJson(`https://${host}${path}`, { hosts: [host], name, method: "POST", headers: { "content-type": "application/json" }, body, timeoutMs: 12_000, maxBytes });
  return calls.map(([method], id) => {
    const one = Array.isArray(data) ? data.find((row) => row?.id === id) : null;
    if (one && "result" in one && !(one.result === null && method !== "eth_getTransactionByHash")) return one.result;
    // A call that the contract refuses is an answer. Anything else is the node's own trouble.
    if (one?.error && method === "eth_call" && REFUSED.test(one.error.message ?? "")) return null;
    throw unavailable(`${name} didn't answer every call. Try again shortly.`);
  });
}
// Asks each public node in turn until one answers every call.
async function ask(chain, calls, { maxBytes = 2_000_000, blocks = 0 } = {}) {
  let trouble;
  for (const pause of [0, 1500, 4000]) {
    if (pause) await wait(pause);
    for (const node of MARKETS[chain].nodes) {
      if (blocks && (node.logs === false || blocks > (node.logs ?? Infinity))) continue;
      try {
        const found = [];
        for (let i = 0; i < calls.length; i += node.batch ?? 100) found.push(...await askNode(node, CHAINS[chain].name, calls.slice(i, i + (node.batch ?? 100)), maxBytes));
        return found;
      } catch (error) { trouble = error; }
    }
  }
  throw trouble;
}
const call = (to, data) => ["eth_call", [{ to, data }, "latest"]];

async function describe(chain, addresses) {
  const found = await ask(chain, addresses.flatMap((address) => [call(address, "0x95d89b41"), call(address, "0x313ce567")]));
  return addresses.map((address, i) => ({ address, symbol: readSymbol(found[2 * i]), decimals: found[2 * i + 1]?.length >= 66 ? Number(BigInt(found[2 * i + 1])) : null }));
}

// What an address is: a pool, a token, a collection or something else.
export async function whatIs(chain, address) {
  const [code, first, second, decimals, nft] = await ask(chain, [["eth_getCode", [address, "latest"]], call(address, "0x0dfe1681"), call(address, "0xd21220a7"), call(address, "0x313ce567"), call(address, `0x01ffc9a7${"80ac58cd".padEnd(64, "0")}`)]);
  if (!code || code === "0x" || code.startsWith("0xef0100")) return { kind: "wallet" };
  if (place(first) && place(second)) return { kind: "pool", tokens: [place(first), place(second)] };
  if (nft?.length >= 66 && BigInt(nft) === 1n) return { kind: "collection" };
  return { kind: decimals?.length >= 66 ? "token" : "other" };
}

// Every pool that the main exchanges hold for a pair, with the quote token's balance in each.
export async function poolsFor(chain, token, quotes) {
  const market = MARKETS[chain];
  const pairs = quotes.filter((quote) => quote && quote.toLowerCase() !== token.toLowerCase());
  const looks = pairs.flatMap((quote) => [...market.wide.flatMap((factory) => [100, 500, factory === PANCAKE ? 2500 : 3000, 10_000].map((fee) => ({ quote, wide: true, request: call(factory, `0x1698ee82${pad(token)}${pad(quote)}${pad(fee)}`) }))), ...market.narrow.map((factory) => ({ quote, wide: false, request: call(factory, `0xe6a43905${pad(token)}${pad(quote)}`) }))]);
  const answers = await ask(chain, looks.map(({ request }) => request));
  const pools = looks.map((look, i) => ({ quote: look.quote, wide: look.wide, address: place(answers[i]) })).filter(({ address }) => address);
  if (!pools.length) return [];
  const held = await ask(chain, pools.map(({ quote, address }) => call(quote, `0x70a08231${pad(address)}`)));
  return pools.map((pool, i) => ({ ...pool, held: held[i] ? BigInt(held[i]) : 0n }));
}

// One ETH or BNB in dollars, from the deepest pool against a stablecoin.
async function coinPrice(symbol) {
  const [chain, pool, shift] = symbol === "WBNB" ? ["bsc", "0x36696169c63e42cd08ce11f5deebbcebae652050", 0] : ["ethereum", "0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640", 12];
  const [slot] = await ask(chain, [call(pool, "0x3850c7bd")]);
  const root = Number(word(slot ?? "0x", 0)) / 2 ** 96;
  return root > 0 ? 10 ** shift / root ** 2 : null;
}

const hex = (number) => `0x${Math.max(0, Math.round(number)).toString(16)}`;

// The latest logs, looking back further while there are too few to judge.
async function logs(chain, address, topics, enough) {
  const { seconds, reach } = MARKETS[chain];
  const [head] = await ask(chain, [["eth_getBlockByNumber", ["latest", false]]]);
  const top = Number(BigInt(head?.number ?? "0x0"));
  if (!top) throw unavailable(`${CHAINS[chain].name} sent an unreadable block. Try again shortly.`);
  let rows = [];
  let span = 0;
  for (const minutes of [20, 200, 1440]) {
    const blocks = Math.min(reach, Math.round((minutes * 60) / seconds));
    if (blocks === span) break;
    const [found] = await ask(chain, [["eth_getLogs", [{ address, topics, fromBlock: hex(top - blocks), toBlock: hex(top) }]]], { maxBytes: 8_000_000, blocks }).catch((error) => { if (span) return [null]; throw error; });
    if (!found) break;
    [rows, span] = [found, blocks];
    if (rows.length >= enough) break;
  }
  if (!span) throw unavailable(`${CHAINS[chain].name} didn't return the trades. Try again shortly.`);
  const [oldest] = await ask(chain, [["eth_getBlockByNumber", [hex(top - span), false]]]).catch(() => [null]);
  const end = Number(BigInt(head.timestamp)) * 1000;
  const start = oldest?.timestamp ? Number(BigInt(oldest.timestamp)) * 1000 : end - span * seconds * 1000;
  const when = (block) => end - ((top - Number(BigInt(block))) / span) * (end - start);
  return { rows: rows.filter(({ removed }) => !removed), hours: (end - start) / 3_600_000, when };
}

// The wallet that sent each transaction, for the newest ones.
async function senders(chain, hashes) {
  const parts = [];
  for (let i = 0; i < hashes.length; i += 90) parts.push(hashes.slice(i, i + 90));
  const found = await Promise.all(parts.map((part) => ask(chain, part.map((hash) => ["eth_getTransactionByHash", [hash]])).catch(() => [])));
  return new Map(parts.flatMap((part, p) => part.map((hash, i) => [hash, found[p][i]?.from?.toLowerCase() ?? null])));
}

export async function readPool(chain, { address, tokens }) {
  const [first, second] = await describe(chain, tokens);
  const quoteFirst = STABLE.test(first.symbol ?? "") ? !STABLE.test(second.symbol ?? "") || COIN.test(second.symbol ?? "") : COIN.test(first.symbol ?? "") && !STABLE.test(second.symbol ?? "") ;
  const [base, quote] = quoteFirst ? [second, first] : [first, second];
  const [{ rows, hours, when }, held, rate, fee] = await Promise.all([
    logs(chain, address, [[...SWAP3, SWAP2]], 60),
    ask(chain, [call(base.address, `0x70a08231${pad(address)}`), call(quote.address, `0x70a08231${pad(address)}`)]),
    STABLE.test(quote.symbol ?? "") ? 1 : COIN.test(quote.symbol ?? "") ? coinPrice(quote.symbol).catch(() => null) : null,
    ask(chain, [call(address, "0xddca3f43")]).then(([word]) => (word?.length >= 66 ? Number(BigInt(word)) / 10_000 : 0.3)).catch(() => null),
  ]);
  const units = (value, { decimals }) => Number(value) / 10 ** (decimals ?? 18);
  const swaps = rows.map(({ topics, data, transactionHash, blockNumber }) => {
    const [a, b] = topics[0] === SWAP2 ? [word(data, 0) - word(data, 2), word(data, 1) - word(data, 3)] : [signed(word(data, 0)), signed(word(data, 1))];
    const [mine, theirs] = quoteFirst ? [b, a] : [a, b];
    return { hash: transactionHash, kind: mine < 0n ? "buy" : "sell", amount: Math.abs(units(mine, base)), quote: Math.abs(units(theirs, quote)), at: when(blockNumber) };
  });
  const last = swaps.at(-1);
  const price = last?.amount > 0 ? last.quote / last.amount : 0;
  const depth = units(BigInt(held[1] ?? "0x0"), quote) + units(BigInt(held[0] ?? "0x0"), base) * price;
  const worth = rate ?? 1;
  const newest = swaps.slice(-180);
  const by = newest.length ? await senders(chain, [...new Set(newest.map(({ hash }) => hash))]) : new Map();
  return {
    name: `${base.symbol ?? "token"} / ${quote.symbol ?? "token"}${fee ? ` ${fee}%` : ""}`, unit: rate ? "$" : quote.symbol ?? "", hours,
    volume: swaps.reduce((sum, one) => sum + one.quote, 0) * worth, depth: depth * worth, count: swaps.length,
    trades: newest.map(({ hash, kind, quote: size, at }) => ({ wallet: by.get(hash), kind, usd: size * worth, at })).filter(({ wallet, usd }) => wallet && usd > 0),
  };
}

// Transfers of a collection, without the ones that make or burn a piece.
export async function readCollection(chain, address) {
  const [{ rows, hours, when }, [name]] = await Promise.all([logs(chain, address, [MOVED], 150), ask(chain, [call(address, "0x06fdde03")])]);
  const moves = rows.filter(({ topics }) => topics.length === 4).map(({ topics, blockNumber }) => ({ from: `0x${topics[1].slice(26)}`, to: `0x${topics[2].slice(26)}`, piece: BigInt(topics[3]).toString(), at: when(blockNumber) })).filter(({ from, to }) => !/^0x0+$/.test(from) && !/^0x0+$/.test(to) && from !== to);
  // A piece lent to a vault or staked in a contract comes back without a sale.
  const holders = [...new Set(moves.flatMap(({ from, to }) => [from, to]))].slice(0, 270);
  const parts = [holders.slice(0, 90), holders.slice(90, 180), holders.slice(180)].filter((part) => part.length);
  const codes = (await Promise.all(parts.map((part) => ask(chain, part.map((one) => ["eth_getCode", [one, "latest"]])).catch(() => part.map(() => null))))).flat();
  const contracts = new Set(holders.filter((_, i) => codes[i]?.length > 2 && !codes[i].startsWith("0xef0100")));
  return { name: readSymbol(name), hours, moves: moves.filter(({ from, to }) => !contracts.has(from) && !contracts.has(to)) };
}
