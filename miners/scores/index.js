import { createService } from "../../lib/service.js";
import { scoreNow } from "./score.js";

export default createService({
  about: { service: "Sports scores", paths: ["/v1/score?game=Lakers"], sources: ["Polymarket public results", "Wikipedia"], notice: "Text from Wikipedia is under CC BY-SA 4.0." },
  tellsRefusals: true,
  reviews: { field: "sports scores and fixtures", outs: ["status"] },
  kinds: { sentence: /\?|\s\S+\s\S+\s/, date: /\b20\d\d\b/, versus: /\bvs?\b/i, now: /\b(?:live|now|today|tonight|next)\b/i },
  routes: { "/v1/score": { params: { game: { required: true, max: 6000, multiline: true } }, reads: "game", handle: (params, env) => scoreNow(params, env) } },
});
