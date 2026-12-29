import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { sentiment } from "./tone.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Sentiment",
    paths: ["/v1/sentiment?text=The%20room%20was%20lovely"],
    sources: ["the text you send", "a language model, with word lists behind it"],
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, lines: /\n/, digits: /\d/ },
  routes: {
    "/v1/sentiment": {
      params: { text: { required: true, max: 6000, multiline: true } },
      reads: "text",
      handle: (params, env) => cache.get(JSON.stringify(params), 30 * 60_000, () => sentiment(params, env.AI)),
    },
  },
});
