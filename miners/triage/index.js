import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { parseCveId } from "../cve/cvss.js";
import { triage } from "./triage.js";

const HOUR = 3_600_000;
const cache = new TtlCache();
const keepFor = (result) => (result.source === "NVD" && result.epss !== null && result.known_exploited !== null ? HOUR : HOUR / 6);

export default createService({
  about: {
    service: "Vulnerability triage",
    paths: ["/v1/triage?cve_id=CVE-2021-44228"],
    sources: ["NVD", "CVE Program", "CISA Known Exploited Vulnerabilities", "FIRST EPSS"],
    notice: "This product uses the NVD API but is not endorsed or certified by the NVD.",
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/ },
  routes: {
    "/v1/triage": {
      params: { cve_id: { required: true, max: 2000 } },
      reads: "cve_id",
      handle: ({ cve_id, question = "" }, env) => {
        const id = parseCveId(/\bCVE-\d{4}-\d{4,}/i.test(cve_id) ? cve_id : `${cve_id} ${question}`);
        return cache.get(id, keepFor, () => triage(id, env.NVD_API_KEY));
      },
    },
  },
});
