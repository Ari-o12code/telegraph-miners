import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { quote } from "./rates.js";
import { SOURCES } from "./sources.js";

const cache = new TtlCache({ maxEntries: 10 });
const loadSource = (key) => cache.get(key, 15 * 60_000, SOURCES[key].load);

export default createService({
  about: {
    service: "Published US interest rates",
    paths: ["/v1/rate?rate=US%20bank%20prime%20loan%20rate"],
    sources: Object.values(SOURCES).map((source) => source.name),
    notice:
      "Rates are repeated from the sources named above and may be revised by them. The Federal Reserve Bank of New York and Freddie Mac do not endorse this service and are not liable for its use.",
  },
  routes: {
    "/v1/rate": {
      params: { rate: { required: true, max: 200 } },
      handle: ({ rate }) => quote(rate, loadSource),
    },
  },
});
