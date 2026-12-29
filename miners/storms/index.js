import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { stormRisk } from "./risk.js";

const cache = new TtlCache();

export default createService({
  about: { service: "Storm risk", paths: ["/v1/storm?location=Lagos,%20Nigeria&window_hours=24"], sources: ["weather data by Open-Meteo.com, CC BY 4.0", "warnings from the US National Weather Service", "town names from GeoNames, CC BY 4.0"] },
  tellsRefusals: true,
  explains: "storms and severe weather",
  kinds: { sentence: /\?|\s\S+\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/storm": {
      params: { location: { required: true, max: 300 }, window_hours: { max: 10 } },
      reads: "location",
      handle: (params) => cache.get(JSON.stringify(params).toLowerCase(), 300_000, () => stormRisk(params)),
    },
  },
});
