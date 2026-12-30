import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { airQuality } from "./air.js";

const cache = new TtlCache();

export default createService({
  about: { service: "Air quality", paths: ["/v1/air?location=Lagos,%20Nigeria"], sources: ["air data by Open-Meteo from Copernicus CAMS, CC BY 4.0", "GeoNames, CC BY 4.0"], notice: "Values are modelled, not read from a monitor in the street." },
  explains: "air quality",
  tellsRefusals: true,
  reviews: { field: "air quality", outs: ["aqi", "category", "dominant_pollutant"] },
  kinds: { sentence: /\?|\s\S+\s\S+\s/, digits: /\d/, compares: /\b(?:vs|versus|compare|worse|cleaner)\b/i, ahead: /\b(?:tomorrow|forecast|next|will)\b/i },
  routes: {
    "/v1/air": {
      params: { location: { required: true, max: 2000 } },
      reads: "location",
      handle: (params) => cache.get(JSON.stringify(params).toLowerCase(), 10 * 60_000, () => airQuality(params)),
    },
  },
});
