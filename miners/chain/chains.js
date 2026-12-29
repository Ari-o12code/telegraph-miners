import { notCovered } from "../../lib/errors.js";

const at = (id, name, coin, node, drpc, tokens, more = []) => ({ id, name, coin, hosts: [`${node}.publicnode.com`, `${drpc}.drpc.org`, ...more], tokens });

// Two free node services for every chain, then other public nodes where there are any.
// Contract addresses are checked against the contract's own symbol on every read.
export const CHAINS = {
  ethereum: at(1, "Ethereum", "ETH", "ethereum-rpc", "eth", {
    USDC: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", USDT: "0xdac17f958d2ee523a2206206994597c13d831ec7", DAI: "0x6b175474e89094c44da98b954eedeac495271d0f", WETH: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2",
    WBTC: "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599", LINK: "0x514910771af9ca656af840dff83e8264ecf986ca", UNI: "0x1f9840a85d5af5bf1d1762f925bdaddc4201f984", AAVE: "0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9",
    SHIB: "0x95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce", PEPE: "0x6982508145454ce325ddbe47a25d4ec3d2311933", STETH: "0xae7ab96520de3a18e5e111b5eaab095312d7fe84", LDO: "0x5a98fcbea516cf06857215779fd812ca3bef1b32",
    ENS: "0xc18360217d8f7ab5e7c516566761ea12ce7f9d72", PYUSD: "0x6c3ea9036406852006290770bedfcaba0e23a0e8",
  }, ["cloudflare-eth.com", "rpc.mevblocker.io"]),
  base: at(8453, "Base", "ETH", "base-rpc", "base", { USDC: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", WETH: "0x4200000000000000000000000000000000000006", CBBTC: "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf" }, ["mainnet.base.org", "base.gateway.tenderly.co", "base-mainnet.public.blastapi.io"]),
  arbitrum: at(42161, "Arbitrum One", "ETH", "arbitrum-one-rpc", "arbitrum", {
    USDC: "0xaf88d065e77c8cc2239327c5edb3a432268e5831", USDT: "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9", ARB: "0x912ce59144191c1204e64559fe8253a0e49e6548", WETH: "0x82af49447d8a07e3bd95bd0d56f35241523fbab1",
  }, ["arb1.arbitrum.io/rpc", "arbitrum-one.public.blastapi.io", "arbitrum-one-public.nodies.app"]),
  optimism: at(10, "OP Mainnet", "ETH", "optimism-rpc", "optimism", { USDC: "0x0b2c639c533813f4aa9d7837caf62653d097ff85", OP: "0x4200000000000000000000000000000000000042", WETH: "0x4200000000000000000000000000000000000006" }, ["mainnet.optimism.io", "optimism.gateway.tenderly.co", "optimism-public.nodies.app"]),
  polygon: at(137, "Polygon", "POL", "polygon-bor-rpc", "polygon", { USDC: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", USDT: "0xc2132d05d31c914a87c6611c10748aeb04b58e8f", WETH: "0x7ceb23fd6bc0add59e62ac25578270cff1b9f619" }, ["polygon.gateway.tenderly.co"]),
  bsc: at(56, "BNB Smart Chain", "BNB", "bsc-rpc", "bsc", { USDT: "0x55d398326f99059ff775485246999027b3197955", USDC: "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d", CAKE: "0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82" }, ["bsc-dataseed.bnbchain.org", "bsc-mainnet.public.blastapi.io"]),
  avalanche: at(43114, "Avalanche C-Chain", "AVAX", "avalanche-c-chain-rpc", "avalanche", { USDC: "0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e", USDT: "0x9702230a8ea53601f5cd2dc00fdbc13d4df4a8c7" }, ["api.avax.network/ext/bc/C/rpc"]),
  gnosis: at(100, "Gnosis Chain", "xDAI", "gnosis-rpc", "gnosis", {}, ["rpc.gnosischain.com", "gnosis.gateway.tenderly.co"]),
  sepolia: at(11155111, "Ethereum Sepolia", "ETH", "ethereum-sepolia-rpc", "sepolia", {}),
};

const NAMES = {
  ethereum: "ethereum", eth: "ethereum", mainnet: "ethereum", "ethereum mainnet": "ethereum", "eth mainnet": "ethereum", 1: "ethereum",
  base: "base", "base mainnet": "base", 8453: "base",
  arbitrum: "arbitrum", "arbitrum one": "arbitrum", arb: "arbitrum", 42161: "arbitrum",
  optimism: "optimism", "op mainnet": "optimism", op: "optimism", "optimism mainnet": "optimism", 10: "optimism",
  polygon: "polygon", matic: "polygon", "polygon pos": "polygon", pol: "polygon", "polygon mainnet": "polygon", 137: "polygon",
  bsc: "bsc", bnb: "bsc", "bnb chain": "bsc", "bnb smart chain": "bsc", "binance smart chain": "bsc", 56: "bsc",
  avalanche: "avalanche", avax: "avalanche", "avalanche c-chain": "avalanche", "avalanche c chain": "avalanche", 43114: "avalanche",
  gnosis: "gnosis", "gnosis chain": "gnosis", xdai: "gnosis", 100: "gnosis",
  sepolia: "sepolia", "ethereum sepolia": "sepolia", "eth sepolia": "sepolia", 11155111: "sepolia",
};

export function parseChain(text) {
  const name = text.toLowerCase().replace(/^the /, "").replace(/ (?:network|blockchain|l2)$/, "").replace(/\s+/g, " ").trim();
  if (!Object.hasOwn(NAMES, name)) {
    const loose = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
    const inside = Object.keys(NAMES).filter((key) => !/^\d+$/.test(key) || /chain ?id|eip155/.test(loose)).sort((a, b) => b.length - a.length).find((key) => loose.includes(` ${key.replace(/-/g, " ")} `));
    if (inside && ((NAMES[inside] === "sepolia" && !/ (?:base|arbitrum|optimism|op|polygon|unichain|linea|scroll) /.test(loose)) || !/sepolia|testnet|goerli|holesky|amoy|fuji|classic| pow |zkevm|nova/.test(loose))) return CHAINS[NAMES[inside]];
  }
  if (!Object.hasOwn(NAMES, name)) throw notCovered(`I read ${Object.values(CHAINS).map((chain) => chain.name).join(", ")}, not ${text.slice(0, 40)}.`);
  return CHAINS[NAMES[name]];
}
