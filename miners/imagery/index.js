import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { analyse } from "./scene.js";

const cache = new TtlCache();

export default createService({
  about: { service: "Satellite images", paths: ["/v1/scene?location=Lake%20Mead"], sources: ["contains modified Copernicus Sentinel data", "Earth Search by Element 84", "place notes from Wikipedia, CC BY-SA 4.0", "place search by OpenStreetMap contributors, ODbL", "town names from GeoNames, CC BY 4.0"] },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/scene": {
      params: { location: { required: true, max: 400 } },
      reads: "location",
      handle: (params) => cache.get(JSON.stringify(params).toLowerCase(), 3_600_000, () => analyse(params)),
    },
  },
});
