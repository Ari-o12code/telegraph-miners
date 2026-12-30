import { createService } from "../../lib/service.js";
import { moderate } from "./review.js";

export default createService({
  about: { service: "Content moderation", paths: ["/v1/moderate?text=Buy%20cheap%20followers%20now%2C%20click%20here"], sources: ["published rules for eleven kinds of harmful content"], notice: "Close cases should go to a person." },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, quoted: /["“]/ },
  routes: { "/v1/moderate": { params: { text: { required: true, max: 8000, multiline: true } }, reads: "text", handle: (params) => moderate(params) } },
});
