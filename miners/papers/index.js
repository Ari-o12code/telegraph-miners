import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { searchPapers } from "./search.js";

const cache = new TtlCache();

export default createService({
  about: { service: "Research paper search", paths: ["/v1/papers?query=CRISPR%20gene%20editing%20for%20sickle%20cell%20disease"], sources: ["Crossref", "arXiv", "OpenAlex", "DataCite"], notice: "None of them endorses this service." },
  tellsRefusals: true,
  explains: "published research",
  kinds: { sentence: /\?|\s\S+\s\S+\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/papers": {
      params: { query: { required: true, max: 600 } },
      reads: "query",
      handle: (params) => cache.get(`${params.query}|${params.question ?? ""}`.toLowerCase(), 3_600_000, () => searchPapers(params)),
    },
  },
});
