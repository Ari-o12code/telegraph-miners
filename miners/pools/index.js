import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { readPool } from "./pools.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Trading pool liquidity",
    paths: ["/v1/liquidity?pool=USDC/WETH%200.05%25&chain=ethereum"],
    sources: ["GeckoTerminal", "DexScreener"],
  },
  routes: {
    "/v1/liquidity": {
      params: { pool: { required: true, max: 120 }, chain: { required: true, max: 60 } },
      handle: (params) => cache.get(JSON.stringify([params.pool, params.chain.toLowerCase()]), 60_000, () => readPool(params)),
    },
  },
});
