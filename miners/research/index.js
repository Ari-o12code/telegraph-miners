import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { research } from "./research.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Research answers",
    paths: ["/v1/research?question=Does%20walking%20lower%20blood%20pressure%3F"],
    sources: ["OpenAlex", "Europe PMC", "Wikipedia", "a language model"],
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, lines: /\n/, digits: /\d/ },
  routes: {
    "/v1/research": {
      params: { question: { required: true, max: 6000, multiline: true } },
      reads: "question",
      handle: (params, env) => cache.get(JSON.stringify(params), 30 * 60_000, () => research(params, env.AI)),
    },
  },
});
