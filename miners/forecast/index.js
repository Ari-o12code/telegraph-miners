import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { forecast } from "./outlook.js";

const cache = new TtlCache();

export default createService({
  about: { service: "Weather forecast", paths: ["/v1/forecast?location=Lagos,%20Nigeria&window_hours=24"], sources: ["weather data by Open-Meteo.com, CC BY 4.0", "town names from GeoNames, CC BY 4.0"] },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/forecast": {
      params: { location: { required: true, max: 300 }, window_hours: { max: 10 } },
      reads: "location",
      handle: (params) => cache.get(JSON.stringify(params).toLowerCase(), 600_000, () => forecast(params)),
    },
  },
});
