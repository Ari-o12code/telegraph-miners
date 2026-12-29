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
    sources: ["GLEIF, Global LEI Index", "Annuaire des Entreprises (France)", "Brønnøysund Register Centre (Norway)", "Finnish Patent and Registration Office", "ARES (Czechia)"],
    notice: "In France, Norway, Finland and Czechia it reads the national register. Elsewhere it covers companies that hold a Legal Entity Identifier. No register endorses this service.",
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/company": {
      params: { company: { required: true }, jurisdiction: { required: true } },
      handle: ({ company, jurisdiction }) => cache.get(JSON.stringify([plain(company), plain(jurisdiction)]), 6 * HOUR, () => lookUpCompany({ company, jurisdiction })),
    },
  },
});
