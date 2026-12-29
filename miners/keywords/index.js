import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { extract } from "./extract.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Keyword extraction",
    paths: ["/v1/keywords?text=Solar%20panels%20turn%20sunlight%20into%20electricity"],
    sources: ["the text you send", "a language model, with word statistics behind it"],
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, lines: /\n/, digits: /\d/ },
  routes: {
    "/v1/keywords": {
      params: { text: { required: true, max: 6000, multiline: true } },
      reads: "text",
      handle: (params, env) => cache.get(JSON.stringify(params), 30 * 60_000, () => extract(params, env.AI)),
    },
  },
});
