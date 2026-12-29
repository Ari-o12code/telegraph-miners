import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { checkDocument } from "./check.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Document authenticity",
    paths: ["/v1/document?document=Certificate%20of%20birth%20dated%2030%20February%201999"],
    sources: ["the document you send", "a language model"],
    notice: "Only the issuer can confirm a document for certain.",
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, lines: /\n/, digits: /\d/ },
  routes: {
    "/v1/document": {
      params: { document: { required: true, max: 6000, multiline: true } },
      reads: "document",
      handle: (params, env) => cache.get(JSON.stringify(params), 30 * 60_000, () => checkDocument(params, env.AI)),
    },
  },
});
