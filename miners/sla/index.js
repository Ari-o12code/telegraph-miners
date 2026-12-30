import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { checkSla } from "./check.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Service agreement check",
    paths: ["/v1/sla?service=GitHub&period=last month"],
    sources: ["vendors' own status pages", "SLA.directory, CC BY 4.0, for published commitments"],
    notice: "Downtime from a status page is the vendor's own count. A partial outage counts at 30%, as Statuspage does.",
  },
  explains: "service level agreements",
  reviews: { field: "service level agreements", outs: ["service", "uptime_pct", "sla_target_pct", "compliant"] },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, percent: /\d\s*%/, minutes: /\bminutes?\b|\bhours?\b/i, credit: /\bcredit/i },
  routes: {
    "/v1/sla": {
      params: { service: { required: true, max: 6000, multiline: true }, period: { max: 200 } },
      reads: "service",
      handle: (params) => cache.get(JSON.stringify(params), 5 * 60_000, () => checkSla(params)),
    },
  },
});
