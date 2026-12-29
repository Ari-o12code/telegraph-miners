import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { reply } from "./reply.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Question answering",
    paths: ["/v1/answer?question=Who%20wrote%20Things%20Fall%20Apart%3F", "/v1/chat?message=Why%20is%20the%20sky%20blue%3F"],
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
    "/v1/chat": {
      params: { message: { required: true, max: 6000, multiline: true } },
      reads: "message",
      handle: ({ message }, env) => cache.get(JSON.stringify(message), 30 * 60_000, () => reply({ question: message }, env.AI).then((said) => ({ ...said, reply: said.answer }))),
    },
  },
});
