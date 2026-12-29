import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { checkHealth } from "./check.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "API health",
    paths: ["/v1/health?api=https://api.github.com"],
    sources: ["the API itself", "Cloudflare DNS", "Globalping and check-host.net for a second view", "companies' own status pages"],
    notice: "It sends one plain read with no key, and never returns what the API said.",
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/, percent: /%/ },
  routes: {
    "/v1/health": {
      params: { api: { required: true, max: 2000 } },
      reads: "api",
      handle: (params) => cache.get(JSON.stringify([params.api, params.question]), 45_000, () => checkHealth(params)),
    },
  },
});
