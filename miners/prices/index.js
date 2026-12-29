import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { parseSymbol, price } from "./price.js";

const cache = new TtlCache();

export default createService({
  about: { service: "Crypto prices in US dollars", paths: ["/v1/price?symbol=BTC"], sources: ["Chainlink price feeds, read on chain through PublicNode, dRPC and other public nodes"] },
  tellsRefusals: true,
  explains: "crypto prices",
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/price": {
      params: { symbol: { required: true, max: 300 } },
      reads: "symbol",
      handle: (params) => cache.get(parseSymbol(params.symbol), 10_000, () => price(params)),
    },
  },
});
