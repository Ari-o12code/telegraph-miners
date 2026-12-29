import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { delayRisk } from "./delay.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Shipment delay risk",
    paths: ["/v1/delay?shipment=Container%20from%20Shanghai%20to%20Rotterdam%2C%20due%20in%2030%20days"],
    sources: ["the details in the request", "a language model, with a rule set behind it"],
    notice: "It does not track parcels.",
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, dated: /\b20\d\d\b/, lines: /\n/, json: /[{[]/ },
  routes: {
    "/v1/delay": {
      params: { shipment: { required: true, max: 6000, multiline: true } },
      reads: "shipment",
      handle: (params, env) => cache.get(JSON.stringify(params), 10 * 60_000, () => delayRisk(params, env.AI)),
    },
  },
});
