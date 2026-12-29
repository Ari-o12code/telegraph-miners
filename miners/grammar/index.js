import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { proofread } from "./proofread.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Grammar and spelling check",
    paths: ["/v1/proofread?text=She%20dont%20like%20there%20house"],
    sources: ["the text you send", "a language model"],
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, lines: /\n/, digits: /\d/ },
  routes: {
    "/v1/proofread": {
      params: { text: { required: true, max: 6000, multiline: true } },
      reads: "text",
      handle: (params, env) => cache.get(JSON.stringify(params), 30 * 60_000, () => proofread(params, env.AI)),
    },
  },
});
