import { createService } from "../../lib/service.js";
import { checkCopy } from "./compare.js";

export default createService({
  about: { service: "Plagiarism check", paths: ["/v1/compare?text=The%20fast%20brown%20fox%20jumps%20over%20the%20lazy%20dog&source=The%20quick%20brown%20fox%20jumps%20over%20the%20lazy%20dog"], sources: ["the source that is sent", "Wikipedia", "Wikisource"], notice: "A text sent alone is looked up in Wikipedia and Wikisource only." },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, quoted: /["“][^"”]{10,}["”]/, labelled: /\b(?:source|original|text [ab12])\s*:/i },
  routes: { "/v1/compare": { params: { text: { required: true, max: 12_000, multiline: true }, source: { max: 12_000, multiline: true } }, reads: "text", handle: (params) => checkCopy(params) } },
});
