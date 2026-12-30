import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { detectWash } from "./detect.js";

const cache = new TtlCache();

export default createService({
  about: { service: "Wash trading check", paths: ["/v1/wash?subject=PEPE/WETH"], sources: ["public nodes, for swaps and transfers", "GeckoTerminal, for markets by name"], notice: "Two-way trading can also be arbitrage or market making. This is a first look, not proof." },
  explains: "wash trading",
  tellsRefusals: true,
  reviews: { field: "wash trading in a market", outs: ["verdict", "score", "summary"] },
  kinds: { sentence: /\?|\s\S+\s\S+\s/, address: /0x[0-9a-f]{40}\b/i, pair: /\b[A-Z0-9]{2,10}\/[A-Z]{3,5}\b/, percent: /\d\s*%/ },
  routes: {
    "/v1/wash": {
      params: { subject: { required: true, max: 6000, multiline: true } },
      reads: "subject",
      handle: (params) => cache.get(JSON.stringify(params), 5 * 60_000, () => detectWash(params)),
    },
  },
});
