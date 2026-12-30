import { createService } from "../../lib/service.js";
import { eventOutcome } from "./outcome.js";

// One word for the outcome, beside the name of the winner.
const plainOutcome = (found) => ({ ...found, outcome: found.outcome === "not decided" ? "unresolved" : found.resolved_yes === true ? "yes" : found.resolved_yes === false ? "no" : found.outcome });

export default createService({
  about: { service: "Event outcomes", paths: ["/v1/outcome?event=2026%20NBA%20Finals"], sources: ["Polymarket public results", "Wikidata", "Wikipedia"], notice: "Text from Wikipedia is under CC BY-SA 4.0." },
  tellsRefusals: true,
  reviews: { field: "how public events turned out", outs: ["outcome", "winner", "resolved_yes"] },
  kinds: { sentence: /\?|\s\S+\s\S+\s/, year: /\b20\d\d\b/, claim: /\b(?:verify|confirm|true)\b/i },
  routes: { "/v1/outcome": { params: { event: { required: true, max: 6000, multiline: true } }, reads: "event", handle: async (params, env) => plainOutcome(await eventOutcome(params, env)) } },
});
