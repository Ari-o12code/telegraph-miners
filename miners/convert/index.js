import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { convert, loadDaily, loadSpot } from "./convert.js";

const cache = new TtlCache({ maxEntries: 60 });
const spot = () => cache.get("spot", 60_000, loadSpot);
const daily = (day) => cache.get(`daily ${day ?? "latest"}`, day ? 6 * 3_600_000 : 600_000, () => loadDaily(day));

export default createService({
  about: { service: "Currency conversion", paths: ["/v1/convert?from_currency=USD&to_currency=EUR&amount=100", "/v1/convert?from_currency=GBP&to_currency=JPY&amount=250&date=2024-06-14"], sources: ["Coinbase", "central bank rates, through Frankfurter"] },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/convert": {
      params: { from_currency: { required: true, max: 6000 }, to_currency: { required: true, max: 200 }, amount: { max: 60 }, date: { max: 60 } },
      reads: "from_currency",
      handle: (params) => convert(params, { spot, daily }),
    },
  },
});
