import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { parseTicker, share } from "./share.js";

const cache = new TtlCache();

export default createService({
  about: { service: "US share prices", paths: ["/v1/share?ticker=AAPL"], sources: ["Chainlink share price feeds, read on chain through PublicNode, dRPC and other public nodes"] },
  tellsRefusals: true,
  explains: "share prices and markets",
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/share": {
      params: { ticker: { required: true, max: 300 } },
      reads: "ticker",
      handle: (params) => cache.get(parseTicker(params.ticker), 10_000, () => share(params)),
    },
  },
});
