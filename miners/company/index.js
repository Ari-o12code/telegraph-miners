import { plain } from "../../lib/countries.js";
import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { lookUpCompany } from "./registry.js";

const HOUR = 3_600_000;
const cache = new TtlCache();

export default createService({
  about: {
    service: "Company register records",
    paths: ["/v1/company?company=Tesco%20PLC&jurisdiction=United%20Kingdom"],
    sources: ["GLEIF, Global LEI Index"],
    notice: "Covers companies that hold a Legal Entity Identifier. GLEIF does not endorse this service.",
  },
  routes: {
    "/v1/company": {
      params: { company: { required: true }, jurisdiction: { required: true } },
      handle: ({ company, jurisdiction }) => cache.get(JSON.stringify([plain(company), plain(jurisdiction)]), 6 * HOUR, () => lookUpCompany({ company, jurisdiction })),
    },
  },
});
