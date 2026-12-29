import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { asxShare } from "./share.js";

const cache = new TtlCache();

export default createService({
  about: { service: "Australian share prices", paths: ["/v1/asx?ticker=BHP"], sources: ["ASX", "Yahoo Finance"] },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/asx": {
      params: { ticker: { required: true, max: 400 } },
      reads: "ticker",
      handle: (params) => cache.get(JSON.stringify(params), 15_000, () => asxShare(params)),
    },
  },
});
