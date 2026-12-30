import { createService } from "../../lib/service.js";
import { withVenue } from "../games/venue.js";
import { scoreNow } from "./score.js";

export default createService({
  about: { service: "Sports scores", paths: ["/v1/score?game=Lakers"], sources: ["Polymarket public results", "Wikipedia", "openfootball", "engsoccerdata by James Curley", "international_results", "nflverse, CC BY 4.0", "FiveThirtyEight, CC BY 4.0", "Retrosheet"], notice: "Text from Wikipedia is under CC BY-SA 4.0. Baseball: the information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at www.retrosheet.org." },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, date: /\b20\d\d\b/, versus: /\bvs?\b/i, now: /\b(?:live|now|today|tonight|next)\b/i },
  routes: { "/v1/score": { params: { game: { required: true, max: 6000, multiline: true } }, reads: "game", handle: async (params, env) => withVenue(await scoreNow(params, env), params) } },
});
