import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { profile } from "./wikidata.js";

const cache = new TtlCache();

export default createService({
  about: { service: "Company profile", paths: ["/v1/profile?company=Siemens"], sources: ["Wikidata, CC0", "staff counts from Wikipedia, CC BY-SA 4.0"] },
  tellsRefusals: true,
  explains: "companies",
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/profile": {
      params: { company: { required: true, max: 1000 } },
      reads: "company",
      handle: (params) => cache.get(JSON.stringify(params), 3_600_000, () => profile(params)),
    },
  },
});
