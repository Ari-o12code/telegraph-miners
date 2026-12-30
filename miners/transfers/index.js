import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { verifyTransfer } from "./verify.js";

const cache = new TtlCache();

export default createService({
  about: { service: "Crypto transfer check", paths: ["/v1/transfer?transfer=0x5c504ed432cb51138bcf09aa5e8a410dd4a1e204ef84bfed1be16dfba1b22060"], sources: ["public blockchain nodes, PublicNode and dRPC first", "mempool.space and Blockstream", "TronGrid"], notice: "It reads transfers in the transaction's own records. Coins moved inside a contract call may not show." },
  explains: "crypto transfers",
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, hash: /[0-9a-f]{64}/i, signature: /[1-9A-HJ-NP-Za-km-z]{80,90}/, address: /0x[0-9a-f]{40}\b|\bT[1-9A-HJ-NP-Za-km-z]{33}\b/i, amount: /\d\s*(?:usd[ct]|eth|btc|sol|trx)\b/i },
  routes: {
    "/v1/transfer": {
      params: { transfer: { required: true, max: 6000, multiline: true } },
      reads: "transfer",
      handle: (params) => cache.get(JSON.stringify(params), 60_000, () => verifyTransfer(params)),
    },
  },
});
