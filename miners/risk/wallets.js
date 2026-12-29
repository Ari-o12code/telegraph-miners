import { fetchJson, fetchText } from "../../lib/upstream.js";
import { CHAINS } from "../chain/chains.js";
import { read } from "../chain/rpc.js";
import { mixer } from "./places.js";

const HOUR = 3_600_000;
const RAW = "raw.githubusercontent.com";
const LISTS = `https://${RAW}/0xB10C/ofac-sanctioned-digital-currency-addresses/lists/sanctioned_addresses_`;
// Chainalysis keeps this contract up to date with sanctioned addresses. The call is isSanctioned(address).
const ORACLE = "0x40c57923924b5c5c5455c48d93317139addac8fb";

async function loadOfac(coin) {
  const { text } = await fetchText(`${LISTS}${coin}.txt`, { name: "The OFAC wallet list", hosts: [RAW] });
  return new Set(text.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => (line.startsWith("0x") ? line.toLowerCase() : line)));
}

async function loadScams() {
  const { data } = await fetchJson(`https://${RAW}/scamsniffer/scam-database/main/blacklist/address.json`, { name: "ScamSniffer", hosts: [RAW] });
  return new Set(data.filter((line) => typeof line === "string").map((line) => line.toLowerCase()));
}

const onOracle = (addresses) => read(CHAINS.ethereum, addresses.map((address) => ["eth_call", [{ to: ORACLE, data: `0xdf592f7d${address.slice(2).padStart(64, "0")}` }, "latest"]]), (words) => ({ hits: addresses.filter((_, i) => /1$/.test(words[i])) })).then(({ hits }) => new Set(hits));

const coinOf = (address) => (/^0x/.test(address) ? "ETH" : /^T/.test(address) ? "TRX" : /^(?:bc1|[13])/.test(address) ? "XBT" : "SOL");

// What each list says about each address. A list that doesn't answer is left out, and named as such.
export async function screenWallets(addresses, keep) {
  const evm = addresses.filter((address) => address.startsWith("0x"));
  const coins = [...new Set(addresses.map(coinOf))];
  const asked = {
    "OFAC sanctions list": Promise.all(coins.map((coin) => keep(`ofac ${coin}`, 6 * HOUR, () => loadOfac(coin)))).then((sets) => (address) => sets[coins.indexOf(coinOf(address))].has(address)),
    ...(evm.length > 0 && {
      "Chainalysis sanctions oracle": onOracle(evm).then((hits) => (address) => hits.has(address)),
      "ScamSniffer scam list": keep("scams", 6 * HOUR, loadScams).then((set) => (address) => set.has(address)),
    }),
  };
  const names = Object.keys(asked);
  const settled = await Promise.allSettled(Object.values(asked));
  const checked = names.filter((_, i) => settled[i].status === "fulfilled");
  const on = (address) => names.filter((_, i) => settled[i].status === "fulfilled" && settled[i].value(address));
  return {
    checked,
    found: addresses.flatMap((address) => {
      const lists = on(address);
      const sanctioned = lists.some((name) => /sanctions/.test(name));
      if (sanctioned) return [{ address, kind: "sanctioned", note: `${address} is a sanctioned wallet (${lists.join(", ")})`, weight: 0.97 }];
      if (lists.length > 0) return [{ address, kind: "scam", note: `${address} is on ScamSniffer's list of scam and drainer wallets`, weight: 0.93 }];
      return mixer(address) ? [{ address, kind: "mixer", note: `${address} is the ${mixer(address)}, a mixer that hides where money came from`, weight: 0.85 }] : [];
    }),
  };
}
