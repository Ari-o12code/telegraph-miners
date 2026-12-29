import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { checkClaim } from "./check.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Fact check",
    paths: ["/v1/fact?claim=The%20Nile%20flows%20through%20Egypt"],
    sources: ["Wikipedia", "OpenAlex", "Europe PMC", "a language model"],
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, lines: /\n/, digits: /\d/ },
  routes: {
    "/v1/fact": {
      params: { claim: { required: true, max: 3000, multiline: true } },
      reads: "claim",
      handle: (params, env) => cache.get(JSON.stringify(params), 30 * 60_000, () => checkClaim(params, env.AI)),
    },
  },
});
