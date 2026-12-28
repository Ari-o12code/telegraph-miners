import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { loadRates, rateNow } from "./fx.js";

const cache = new TtlCache({ maxEntries: 1 });
const cached = () => cache.get("rates", 60_000, loadRates);

export default createService({
  about: {
    service: "Currency rates now",
    paths: ["/v1/fx?currency=EUR"],
    sources: ["Coinbase", "European Central Bank, through Frankfurter"],
  },
  routes: {
    "/v1/fx": {
      params: { currency: { required: true, max: 40 } },
      handle: (params) => rateNow(params, cached),
    },
  },
});
