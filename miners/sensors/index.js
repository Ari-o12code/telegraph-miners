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
  routes: {
    "/v1/reading": {
      params: { sensor: { required: true, max: 120 }, metric: { required: true, max: 80 } },
      handle: (params) => cache.get(JSON.stringify([params.sensor, params.metric]).toLowerCase(), 60_000, () => readSensor(params)),
    },
  },
});
