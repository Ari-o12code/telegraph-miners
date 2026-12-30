// Dollar tokens with no proof-of-reserve feed: what stands behind each, its price and its supply on Ethereum.
import { minute, isStale } from "../../lib/feeds.js";
import { unavailable } from "../../lib/errors.js";
import { CHAINS } from "../chain/chains.js";
import { LATEST, inUnits, read, readBlock } from "../chain/rpc.js";

const DAY = 86_400;
// Symbol, token, Chainlink dollar price feed (8 decimals), what backs it, where that can be checked, other names.
const ROWS = [
  ["USDC", "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", "0x8fffffd4afb6115b954bd326cbe7b4ba576818f6", "cash and short-dated US Treasuries held by its issuer, Circle", "off chain, in the monthly attestations that Circle publishes", ["usd coin"]],
  ["USDT", "0xdac17f958d2ee523a2206206994597c13d831ec7", "0x3e7d1eab13ad0104d2750b8863b489d65364e32d", "mostly US Treasury bills, with other assets such as gold, bitcoin and secured loans, held by its issuer, Tether", "off chain, in the quarterly attestations that Tether publishes", ["tether", "tether usd"]],
  ["DAI", "0x6b175474e89094c44da98b954eedeac495271d0f", "0xaed0c38402a5d19df6e4c03f4e2dced6e29c1ee9", "crypto collateral worth more than the debt in Sky's (formerly MakerDAO's) vaults, with stablecoins and tokenized Treasuries", "on chain, in the protocol's vaults", ["dai stablecoin"]],
  ["USDS", "0xdc035d45d973e3ec169d2276ddab16f1e407384f", "0xff30586cd0f29ed462364c7e81375fc0c71219b1", "the same collateral as DAI, in Sky's vaults: overcollateralized crypto, stablecoins and tokenized Treasuries", "on chain, in the protocol's vaults", ["sky dollar", "sky usd"]],
  ["PYUSD", "0x6c3ea9036406852006290770bedfcaba0e23a0e8", "0x8f1df6d7f2db73eece86a18b4381f4707b918fb1", "dollar deposits, US Treasuries and cash equivalents held by its issuer, Paxos", "off chain, in the monthly reports that Paxos publishes", ["paypal usd"]],
  ["RLUSD", "0x8292bb45bf1ee4d140127049757c2e0ff06317ed", "0x26c46b7ad0012ca71f2298ada567dc9af14e7f2a", "dollar deposits, US Treasuries and cash equivalents held for its issuer, Ripple", "off chain, in the monthly attestations that Ripple publishes", ["ripple usd"]],
  ["USDe", "0x4c9edd5852cd905f086c759e8383e09bff1e68b3", "0xa569d910839ae8865da8f8e70fffb0cba869f961", "crypto and stablecoins hedged with short futures by Ethena, and not dollars in a bank", "partly on chain, with custodians' attestations for the rest", ["ethena usde"]],
  ["GHO", "0x40d16fc0246ad3160ccc09b8d0d3a2cd28ae6c2f", "0x3f12643d3f6f874d39c2a4c9f2cd6f2dbac877fc", "crypto collateral worth more than the debt, supplied to Aave", "on chain, in Aave's contracts", ["aave gho"]],
  ["crvUSD", "0xf939e0a03fb07f59a73314e73794be0e57ac1b4e", "0xeef0c605546958c1f899b6fb336c20671f9cd49f", "crypto collateral worth more than the debt, in Curve's lending markets", "on chain, in Curve's contracts", ["curve usd"]],
].map(([asset, token, feed, backing, proof, names]) => ({ asset, token, feed, backing, proof, names: [asset.toLowerCase(), ...names] }));

const PEG = /\b(?:de-?)?peg(?:ged|s)?\b|\bback(?:ed|ing|s)\b|\bcollateral\w*|\breserves? (?:status|ratio)\b|\bsolven\w*/i;

// A stablecoin named by its own contract, or one asked about its backing or peg, unless a bridged copy is meant.
export function stableIn(text, question = "") {
  const address = text.match(/0x[0-9a-f]{40}(?![0-9a-f])/i)?.[0].toLowerCase();
  if (address) return ROWS.find(({ token }) => token === address) ?? null;
  const said = ` ${text.toLowerCase().replace(/[^a-z0-9.]+/g, " ").replace(/\.(?= |$)/g, "")} `;
  if (/ (?:avalanche|avax|bridged|\w+\.e) /.test(said)) return null;
  const found = ROWS.flatMap((row) => row.names.filter((name) => said.includes(` ${name} `)).map((name) => ({ row, size: name.length }))).sort((a, b) => b.size - a.size)[0]?.row;
  if (!found) return null;
  return PEG.test(`${text} ${question}`) || !["USDC", "USDT", "DAI"].includes(found.asset) ? found : null;
}

export async function stable({ asset, token, feed, backing, proof }) {
  const chain = CHAINS.ethereum;
  const call = (to, data) => ["eth_call", [{ to, data }, "latest"]];
  return read(chain, [call(feed, "0xfeaf968c"), call(token, "0x18160ddd"), call(token, "0x313ce567"), LATEST], ([round, supply, places, latest]) => {
    if (!/^0x(?:[0-9a-f]{64}){5}$/i.test(round ?? "") || ![supply, places].every((word) => /^0x[0-9a-f]{64}$/i.test(word ?? ""))) throw unavailable("Ethereum sent an unreadable answer. Try again shortly.");
    const [, answer, , at] = round.slice(2).match(/.{64}/g).map((word) => BigInt(`0x${word}`));
    if (answer <= 0n || isStale(Number(at) * 1000, DAY)) throw unavailable(`The ${asset} price feed has no recent value. Try again later.`);
    const price = Number(answer) / 1e8;
    const issued = Math.round(Number(inUnits(BigInt(supply), Number(BigInt(places)))));
    const off = (price - 1) * 100;
    const held = Math.abs(off) < 0.5;
    const updated = new Date(Number(at) * 1000).toISOString();
    const block = readBlock(latest, chain.name);
    return {
      asset, attested_reserve: null, reserve: null, unit: "USD", price_usd: price, peg_held: held, supply: issued, block: block.number, updated_at: updated, network: chain.name, feed, contract: token, whole: true,
      source: "Chainlink price feed and the token's own contract on Ethereum",
      answer: `${asset} is ${held ? "holding" : "off"} its dollar peg: it trades at $${price.toFixed(4)}, ${Math.abs(off) < 0.005 ? "level with" : `${Math.abs(off).toFixed(2)}% ${off < 0 ? "below" : "above"}`} $1, on Chainlink's price feed (${minute(updated)}). ${issued.toLocaleString("en-US")} ${asset} are in issue on Ethereum, read at block ${block.number}. Its backing is ${backing}. That backing can be checked ${proof}. No Chainlink proof-of-reserve feed that I know covers ${asset} itself, so I can't confirm the reserve figure from the chain.`,
    };
  });
}
