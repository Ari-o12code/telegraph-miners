import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { otherBalance, otherChain, otherFee, otherTransaction } from "./others.js";
import { gasPrice, lookUpTransaction, walletBalance } from "./reads.js";

const SECOND = 1000;
const cache = new TtlCache();
const kept = (name, ttl, work) => (params) => cache.get(JSON.stringify([name, ...Object.values(params), Object.keys(params)]), ttl, () => work(params));
// Bitcoin and Solana have their own readers. Every other chain is an Ethereum one.
const either = (other, evm) => (params) => { const chain = otherChain(params.chain); return chain ? other(chain, params) : evm(params); };
const keepTransaction = ({ status }) => (status === "confirmed" || status === "reverted" ? 60 * SECOND : 5 * SECOND);

export default createService({
  about: {
    service: "Blockchain reads",
    paths: ["/v1/balance?address=vitalik.eth&chain=ethereum", "/v1/transaction?tx_hash=0x...&chain=base", "/v1/gas?chain=ethereum"],
    sources: ["PublicNode, dRPC and other public nodes", "TronGrid", "mempool.space", "blockstream.info"],
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/balance": {
      params: { address: { required: true }, chain: { required: true, max: 60 }, token: { max: 60 } },
      handle: kept("balance", 10 * SECOND, either(otherBalance, walletBalance)),
    },
    "/v1/transaction": {
      params: { tx_hash: { required: true, max: 100 }, chain: { required: true, max: 60 } },
      handle: kept("transaction", keepTransaction, either(otherTransaction, lookUpTransaction)),
    },
    "/v1/gas": {
      params: { chain: { required: true, max: 60 } },
      handle: kept("gas", 10 * SECOND, either(otherFee, gasPrice)),
    },
  },
});
