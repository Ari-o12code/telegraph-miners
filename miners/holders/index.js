import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { holderCount } from "./holders.js";

const cache = new TtlCache();

export default createService({
  about: { service: "Token holder count", paths: ["/v1/holders?token=UNI&chain=Ethereum"], sources: ["Ethplorer and Binplorer", "GeckoTerminal", "Tronscan", "token addresses from the Uniswap default token list"] },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/holders": {
      params: { token: { required: true, max: 400 }, chain: { max: 60 } },
      reads: "token",
      handle: (params) => cache.get(JSON.stringify(params), 5 * 60_000, () => holderCount(params)),
    },
  },
});
