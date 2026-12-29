import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { readSensor } from "./readings.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "River, tide and ocean sensor readings",
    paths: ["/v1/reading?sensor=USGS%2001646500&metric=discharge", "/v1/reading?sensor=46042&metric=wave%20height"],
    sources: ["USGS Water Services", "NOAA CO-OPS", "NOAA National Data Buoy Center"],
    notice: "Readings are provisional. NOAA and USGS do not endorse this service.",
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/reading": {
      params: { sensor: { required: true, max: 120 }, metric: { required: true, max: 80 } },
      handle: (params) => cache.get(JSON.stringify([params.sensor, params.metric]).toLowerCase(), 60_000, () => readSensor(params)),
    },
  },
});
