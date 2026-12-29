import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { assess } from "./assess.js";

const cache = new TtlCache();
const keep = (key, ttl, load) => cache.get(`list ${key}`, ttl, load);

export default createService({
  about: {
    service: "Transaction risk",
    paths: ["/v1/risk?transaction=0x5c504ed432cb51138bcf09aa5e8a410dd4a1e204ef84bfed1be16dfba1b22060"],
    sources: ["public blockchain nodes, PublicNode and dRPC first", "OFAC's sanctioned wallets", "Chainalysis sanctions oracle", "ScamSniffer", "Sourcify", "mempool.space", "a language model for payments described in words"],
    notice: "A low score is not proof that a payment is safe.",
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, hash: /(?:0x)?[0-9a-f]{64}/i, address: /0x[0-9a-f]{40}\b/i, digits: /\d/ },
  routes: {
    "/v1/risk": {
      params: { transaction: { required: true, max: 6000, multiline: true } },
      reads: "transaction",
      handle: (params, env) => cache.get(JSON.stringify([params.transaction, params.question]), 5 * 60_000, () => assess(params, env.AI, keep)),
    },
  },
});
