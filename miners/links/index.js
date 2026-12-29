import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { scan } from "./scan.js";

const cache = new TtlCache();
const keep = (key, ttl, load) => cache.get(`list ${key}`, ttl, load);

export default createService({
  about: {
    service: "Link scan",
    paths: ["/v1/scan?url=https://example.com"],
    sources: ["Cloudflare malware-blocking DNS", "OpenPhish community feed", "malware-filter phishing list", "Spamhaus DROP", "Feodo Tracker", "domain registries, by RDAP"],
    notice: "It reads the address and never opens the page. A clean result is not proof that a page is safe.",
  },
  tellsRefusals: true,
  explains: "unsafe web addresses",
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/scan": {
      params: { url: { required: true, max: 2000 } },
      reads: "url",
      handle: (params) => cache.get(JSON.stringify([params.url, params.question]), 5 * 60_000, () => scan(params, keep)),
    },
  },
});
