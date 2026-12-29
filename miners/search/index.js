import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { search } from "./search.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Web search",
    paths: ["/v1/search?query=latest%20stable%20version%20of%20PostgreSQL"],
    sources: ["Wikipedia, CC BY-SA 4.0", "news outlets through the GDELT Project", "Hacker News", "endoflife.date", "live market, weather and economic figures", "a language model"],
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, now: /\b(?:latest|current|today|now|newest)\b/i, digits: /\d/ },
  routes: {
    "/v1/search": {
      params: { query: { required: true, max: 6000, multiline: true } },
      reads: "query",
      handle: (params, env) => cache.get(JSON.stringify(params), 3 * 60_000, () => search(params, env)),
    },
  },
});
