import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { readIndicator } from "./indicator.js";

const HOUR = 3_600_000;
const cache = new TtlCache();
const cached = (key, load) => cache.get(key, 12 * HOUR, load);

export default createService({
  about: {
    service: "Yearly economic indicators",
    paths: ["/v1/indicator?indicator=unemployment%20rate&country=Nigeria&year=2024"],
    sources: ["World Bank, World Development Indicators", "FRED, for monthly unemployment"],
    notice: "Data from the World Bank, World Development Indicators, under CC BY 4.0. The World Bank does not endorse this service.",
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/indicator": {
      params: { indicator: { required: true }, country: { required: true }, year: { max: 60 } },
      handle: (params) => readIndicator(params, cached),
    },
  },
});
