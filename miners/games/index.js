import { createService } from "../../lib/service.js";
import { scoreNow } from "../scores/score.js";
import { gameResult, teamsIn } from "./game.js";
import { withVenue } from "./venue.js";

// One team with no year means its latest game.
const find = (params, env) => gameResult(params, env).catch(async (error) => {
  if (error.status !== 404 || /\b(?:19|20)\d\d\b/.test(`${params.game} ${params.question ?? ""}`) || teamsIn(params.game, params.question ?? "")) throw error;
  const { status, ...latest } = await scoreNow(params, env).catch(() => { throw error; });
  return status === "final" ? latest : Promise.reject(error);
});
const handle = async (params, env) => withVenue(await find(params, env), params);

export default createService({
  about: { service: "Game results", paths: ["/v1/game?game=Lakers%20vs%20Celtics%202026-02-22"], sources: ["Polymarket public results", "Wikipedia", "openfootball", "engsoccerdata by James Curley", "international_results", "nflverse, CC BY 4.0", "FiveThirtyEight, CC BY 4.0", "Retrosheet"], notice: "Text from Wikipedia is under CC BY-SA 4.0. Baseball: the information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at www.retrosheet.org." },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, date: /\b20\d\d\b/, versus: /\bvs?\b/i, final: /\bfinals?\b|super bowl/i },
  routes: { "/v1/game": { params: { game: { required: true, max: 6000, multiline: true } }, reads: "game", handle } },
});
