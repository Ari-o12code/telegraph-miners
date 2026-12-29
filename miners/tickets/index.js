import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { resolveTicket } from "./resolve.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Support ticket resolution",
    paths: ["/v1/ticket?ticket=I%20was%20charged%20twice%20for%20my%20subscription%20this%20month"],
    sources: ["the ticket's own text", "a language model, with a playbook behind it"],
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, lines: /\n/, json: /[{[]/, digits: /\d/ },
  routes: {
    "/v1/ticket": {
      params: { ticket: { required: true, max: 6000, multiline: true } },
      reads: "ticket",
      handle: (params, env) => cache.get(JSON.stringify(params), 10 * 60_000, () => resolveTicket(params, env.AI)),
    },
  },
});
