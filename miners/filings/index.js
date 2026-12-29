import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { searchFilings } from "./search.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Regulatory filings",
    paths: ["/v1/filings?entity=Apple&period=last%2090%20days"],
    sources: ["SEC EDGAR", "US Federal Register", "openFDA recalls"],
    notice: "It covers US registers only.",
  },
  tellsRefusals: true,
  explains: "company filings and securities rules",
  kinds: { sentence: /\?|\s\S+\s\S+\s/, form: /\b(?:10-?k|10-?q|8-?k|s-?1|form \d)\b/i, recall: /recall/i, digits: /\d/ },
  routes: {
    "/v1/filings": {
      params: { entity: { required: true, max: 2000 }, period: { max: 200 } },
      reads: "entity",
      handle: (params) => cache.get(JSON.stringify([params.entity, params.period, params.question]), 10 * 60_000, () => searchFilings(params)),
    },
  },
});
