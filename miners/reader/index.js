import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { readContent } from "./read.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Content extraction",
    paths: ["/v1/extract?content=Invoice%2012%2C%20total%20%2440&fields=total"],
    sources: ["the content or page you name", "a language model, with patterns behind it"],
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, lines: /\n/, digits: /\d/ },
  routes: {
    "/v1/extract": {
      params: { content: { required: true, max: 7000, multiline: true }, fields: { max: 1500, multiline: true }, question: { max: 7000, multiline: true } },
      reads: "content",
      handle: (params, env) => cache.get(JSON.stringify(params), 30 * 60_000, () => readContent(params, env.AI)),
    },
  },
});
