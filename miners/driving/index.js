import { createService } from "../../lib/service.js";
import { tripTime } from "./trip.js";

export default createService({
  about: { service: "Trip times", paths: ["/v1/trip?origin=Lagos&destination=Ibadan"], sources: ["OpenStreetMap contributors, ODbL", "FOSSGIS route service"], notice: "Times are estimates without live traffic." },
  explains: "driving, cycling and walking times between places",
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, clock: /\b\d{1,2}(?::\d\d)? ?[ap]m\b|\b\d{1,2}:\d\d\b/i, address: /\b\d+ \p{Lu}/u, airport: /\bairport\b/i, figures: /\bmph\b|\bkm\/h\b/i },
  routes: {
    "/v1/trip": {
      params: { origin: { required: true, max: 6000, multiline: true }, destination: { required: true, max: 6000, multiline: true } },
      reads: "origin",
      handle: (params) => tripTime(params),
    },
  },
});
