import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { temperature } from "./reading.js";

const cache = new TtlCache();

export default createService({
  about: { service: "Temperature now", paths: ["/v1/temperature?location=Lagos,%20Nigeria"], sources: ["weather data by Open-Meteo.com, CC BY 4.0", "airport weather reports from the US National Weather Service", "town names from GeoNames, CC BY 4.0"] },
  tellsRefusals: true,
  explains: "weather and temperature",
  kinds: { sentence: /\?|\s\S+\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/temperature": {
      params: { location: { required: true, max: 300 } },
      reads: "location",
      handle: (params) => cache.get(params.location.toLowerCase(), 120_000, () => temperature(params)),
    },
  },
});
