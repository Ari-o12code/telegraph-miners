import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { lookUp, parseCveId } from "./cvss.js";

const HOUR = 3_600_000;
const cache = new TtlCache();
const keepFor = (result) => (result.source === "NVD" && result.status === "scored" ? 6 * HOUR : HOUR / 6);

export default createService({
  about: {
    service: "CVE severity",
    paths: ["/v1/cvss?cve_id=CVE-2021-44228"],
    sources: ["NVD", "CVE Program"],
    notice: "This product uses the NVD API but is not endorsed or certified by the NVD.",
  },
  routes: {
    "/v1/cvss": {
      params: { cve_id: { required: true, max: 300 } },
      handle: ({ cve_id }, env) => {
        const id = parseCveId(cve_id);
        return cache.get(id, keepFor, () => lookUp(id, env.NVD_API_KEY));
      },
    },
  },
});
