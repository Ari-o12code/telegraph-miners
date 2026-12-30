import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { answerNews } from "./answer.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "News headlines",
    paths: ["/v1/headlines?topic=renewable%20energy"],
    sources: ["The GDELT Project, https://www.gdeltproject.org", "Wikipedia, CC BY-SA 4.0", "Hacker News", "NASA", "a language model"],
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, period: /\b(?:last|past|today|yesterday|this (?:week|month)|hours?|days?)\b/i, digits: /\d/ },
  routes: {
    "/v1/headlines": {
      params: { topic: { required: true, max: 2000 } },
      reads: "topic",
      handle: (params, env) => cache.get(JSON.stringify(params), 5 * 60_000, () => answerNews(params, env.AI)),
    },
  },
});
