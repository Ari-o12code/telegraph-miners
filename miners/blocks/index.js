import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { accountAt } from "./state.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Account state at a past block",
    paths: ["/v1/account?address=vitalik.eth&block=21000000&chain=ethereum", "/v1/account?address=vitalik.eth&block=21000000&metric=tx_count"],
    sources: ["public archive nodes from Tenderly, dRPC, Blast, Nodies, MEV Blocker and Tatum"],
  },
  tellsRefusals: true,
  explains: "blockchain account history",
  kinds: { sentence: /\?|\s\S+\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/account": {
      params: { address: { required: true, max: 300 }, block: { required: true, max: 100 }, chain: { max: 60 }, metric: { max: 60 } },
      reads: "address",
      handle: (params) => cache.get(JSON.stringify([params.address, params.block, params.chain, params.metric, params.question]), 30_000, () => accountAt(params)),
    },
  },
});
