import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { gasPrice, lookUpTransaction, validatorBalance, walletBalance } from "./reads.js";

const SECOND = 1000;
const cache = new TtlCache();
const kept = (name, ttl, work) => (params) => cache.get(JSON.stringify([name, ...Object.values(params).map((value) => value.toLowerCase()), Object.keys(params)]), ttl, () => work(params));
const keepTransaction = ({ status }) => (status === "confirmed" || status === "reverted" ? 60 * SECOND : 5 * SECOND);

export default createService({
  about: {
    service: "Blockchain reads",
    paths: ["/v1/balance?address=vitalik.eth&chain=ethereum", "/v1/transaction?tx_hash=0x...&chain=base", "/v1/gas?chain=ethereum", "/v1/validator?validator_index=1000"],
    sources: ["PublicNode", "dRPC"],
  },
  routes: {
    "/v1/balance": {
      params: { address: { required: true }, chain: { required: true, max: 60 }, token: { max: 60 } },
      handle: kept("balance", 10 * SECOND, walletBalance),
    },
    "/v1/transaction": {
      params: { tx_hash: { required: true, max: 80 }, chain: { required: true, max: 60 } },
      handle: kept("transaction", keepTransaction, lookUpTransaction),
    },
    "/v1/gas": {
      params: { chain: { required: true, max: 60 } },
      handle: kept("gas", 10 * SECOND, gasPrice),
    },
    "/v1/validator": {
      params: { validator_index: { required: true, max: 40 } },
      handle: kept("validator", 300 * SECOND, validatorBalance),
    },
  },
});
