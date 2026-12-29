import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { checkUptime } from "./check.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Website uptime",
    paths: ["/v1/uptime?target=wikipedia.org"],
    sources: ["the site itself", "Cloudflare DNS", "Globalping and check-host.net for a second view", "companies' own status pages"],
    notice: "A check shows one moment, not a record of past uptime.",
  },
  tellsRefusals: true,
  explains: "server uptime",
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/, percent: /%/ },
  routes: {
    "/v1/uptime": {
      params: { target: { required: true, max: 2000 } },
      reads: "target",
      handle: (params) => cache.get(JSON.stringify([params.target, params.question]), 45_000, () => checkUptime(params)),
    },
  },
});
