import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { review } from "./review.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Code review",
    paths: ["/v1/code-review?code=def%20half(x)%3A%20return%20x%20%2F%200"],
    sources: ["the code you send", "GitHub", "a language model"],
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, lines: /\n/, digits: /\d/ },
  routes: {
    "/v1/code-review": {
      params: { code: { required: true, max: 7000, multiline: true }, question: { max: 7000, multiline: true } },
      reads: "code",
      handle: (params, env) => cache.get(JSON.stringify(params), 30 * 60_000, () => review(params, env.AI)),
    },
  },
});
