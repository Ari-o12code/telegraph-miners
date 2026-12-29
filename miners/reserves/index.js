import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { parseAsset, reserve } from "./reserve.js";

const cache = new TtlCache();

export default createService({
  about: { service: "Token reserves", paths: ["/v1/reserve?asset=WBTC"], sources: ["Chainlink proof-of-reserve feeds, read on chain through PublicNode, dRPC and other public nodes"], notice: "Reports what the feed says. It does not audit the reserve." },
  tellsRefusals: true,
  explains: "token reserves, proof of reserves, stablecoins and tokenized assets",
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/reserve": {
      params: { asset: { required: true, max: 300 } },
      reads: "asset",
      handle: (params) => { const { asset, insteadOf } = parseAsset(params.asset); return cache.get(`${asset}|${insteadOf ?? ""}|${params.question ?? ""}`, 60_000, () => reserve(params)); },
    },
  },
});
