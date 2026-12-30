import { createService } from "../../lib/service.js";
import { gameResult } from "./game.js";

export default createService({
  about: { service: "Game results", paths: ["/v1/game?game=Lakers%20vs%20Celtics%202026-02-22"], sources: ["Polymarket public results", "Wikipedia"], notice: "Text from Wikipedia is under CC BY-SA 4.0." },
  tellsRefusals: true,
  reviews: { field: "sports results", outs: ["winner"] },
  kinds: { sentence: /\?|\s\S+\s\S+\s/, date: /\b20\d\d\b/, versus: /\bvs?\b/i, final: /\bfinals?\b|super bowl/i },
  routes: { "/v1/game": { params: { game: { required: true, max: 6000, multiline: true } }, reads: "game", handle: (params, env) => gameResult(params, env) } },
});
