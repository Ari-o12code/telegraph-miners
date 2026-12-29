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
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/fx": {
      reads: "currency",
      params: { currency: { required: true, max: 200 } },
      handle: (params) => rateNow(params, cached),
    },
  },
});
