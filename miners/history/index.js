import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { record } from "./record.js";

const cache = new TtlCache();

export default createService({
  about: { service: "Past weather", paths: ["/v1/record?location=Lagos,%20Nigeria&date=2025-07-14"], sources: ["weather data by Open-Meteo.com, CC BY 4.0", "town names from GeoNames, CC BY 4.0"] },
  tellsRefusals: true,
  explains: "weather records and forecasts",
  kinds: { sentence: /\?|\s\S+\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/record": {
      params: { location: { required: true, max: 300 }, date: { required: true, max: 300 } },
      reads: "location",
      handle: (params) => cache.get(JSON.stringify(params).toLowerCase(), 3_600_000, () => record(params)),
    },
  },
});
