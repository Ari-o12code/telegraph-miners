import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { checkHash, checkIndicator, checkUrl } from "./check.js";

const cache = new TtlCache();
const keep = (key, ttl, load) => cache.get(`list ${key}`, ttl, load);
const kept = (name, work) => (params) => cache.get(JSON.stringify([name, Object.values(params)[0]]), 5 * 60_000, () => work(params, keep));

export default createService({
  about: {
    service: "Threat list checks",
    paths: ["/v1/url?url=https://example.com", "/v1/indicator?indicator=8.8.8.8", "/v1/hash?indicator=44d88612fea8a8f36de82e1278abb02f"],
    sources: ["Cloudflare malware-blocking DNS", "OpenPhish community feed", "SANS Internet Storm Center", "Spamhaus DROP", "Feodo Tracker", "blocklist.de", "Team Cymru Malware Hash Registry", "CISA data in the CVE Program's records", "MITRE ATT&CK"],
    notice: "Reports what public lists say. It never opens the address it is asked about.",
  },
  tellsRefusals: true,
  explains: "threat intelligence and malware",
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/url": {
      reads: "url",
      params: { url: { required: true, max: 1500 } },
      handle: kept("url", checkUrl),
    },
    "/v1/indicator": {
      reads: "indicator",
      params: { indicator: { required: true, max: 1500 } },
      handle: kept("indicator", checkIndicator),
    },
    "/v1/hash": {
      reads: "indicator",
      params: { indicator: { required: true, max: 80 } },
      handle: kept("hash", checkHash),
    },
  },
});
