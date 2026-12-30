import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { compareState } from "./compare.js";

const cache = new TtlCache();

export default createService({
  about: { service: "Contract state across chains", paths: ["/v1/state?reference=0x000000000022d473030f116ddee9f6b43ac78ba3&chains=Ethereum,Base"], sources: ["public blockchain nodes, PublicNode and dRPC first"], notice: "Each chain is read at its latest block unless the question names one. Matching code doesn't prove matching settings." },
  explains: "contract state across blockchains",
  reviews: { field: "contract state across blockchains", outs: ["status", "consistent"] },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, address: /0x[0-9a-f]{40}\b/i, hash: /0x[0-9a-f]{64}\b/i, bridge: /\bbridg/i },
  routes: {
    "/v1/state": {
      params: { reference: { required: true, max: 6000, multiline: true }, chains: { max: 300 } },
      reads: "reference",
      handle: (params) => cache.get(JSON.stringify(params), 2 * 60_000, () => compareState(params)),
    },
  },
});
