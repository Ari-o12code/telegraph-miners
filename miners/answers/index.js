import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { reply } from "./reply.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Question answering",
    paths: ["/v1/answer?question=Who%20wrote%20Things%20Fall%20Apart%3F"],
    sources: ["Wikipedia", "a language model"],
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, lines: /\n/, digits: /\d/ },
  routes: {
    "/v1/answer": {
      params: { question: { required: true, max: 6000, multiline: true } },
      reads: "question",
      handle: (params, env) => cache.get(JSON.stringify(params), 30 * 60_000, () => reply(params, env.AI)),
    },
  },
});
