// Read a Chainlink feed from its own contract.
import { unavailable } from "./errors.js";
import { CHAINS } from "../miners/chain/chains.js";
import { LATEST, inUnits, read, readBlock } from "../miners/chain/rpc.js";

const LATEST_ROUND = "0xfeaf968c";
const DECIMALS = "0x313ce567";

// A feed must update at least once each heartbeat. This allows for a late round.
export const isStale = (updated, heartbeat, now = Date.now()) => now - updated > (heartbeat * 1.25 + 600) * 1000;

export async function readFeed({ chain, proxy, decimals, heartbeat }) {
  const on = CHAINS[chain];
  const call = (data) => ["eth_call", [{ to: proxy, data }, "latest"]];
  return read(on, [call(LATEST_ROUND), call(DECIMALS), LATEST], ([round, places, latest]) => {
    const words = /^0x(?:[0-9a-f]{64}){5}$/i.test(round ?? "") ? round.slice(2).match(/.{64}/g).map((word) => BigInt(`0x${word}`)) : null;
    if (!words || !/^0x[0-9a-f]{64}$/i.test(places ?? "") || Number(BigInt(places)) !== decimals) throw unavailable(`The feed on ${on.name} sent an unreadable answer. Try again shortly.`);
    const block = readBlock(latest, on.name);
    const updated = Number(words[3]) * 1000;
    if (words[1] <= 0n || words[1] >> 255n || isStale(updated, heartbeat)) throw unavailable(`The feed on ${on.name} has no recent value. Try again later.`);
    return { raw: words[1], value: inUnits(words[1], decimals), updated: new Date(updated).toISOString(), block: block.number, network: on.name };
  });
}

export const minute = (iso) => `${iso.slice(0, 16).replace("T", " ")} UTC`;
