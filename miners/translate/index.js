import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { translate } from "./translate.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Translation",
    paths: ["/v1/translate?text=Good%20morning&target_language=French"],
    sources: ["the text you send", "a language model", "MyMemory"],
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, lines: /\n/, digits: /\d/ },
  routes: {
    "/v1/translate": {
      params: { text: { required: true, max: 6000, multiline: true }, target_language: { max: 120, multiline: true } },
      reads: "text",
      handle: (params, env) => cache.get(JSON.stringify(params), 30 * 60_000, () => translate(params, env.AI)),
    },
  },
});
