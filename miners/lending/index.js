import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { supplyYield } from "./yields.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Lending supply rates",
    paths: ["/v1/yield?project=aave-v3&symbol=USDC&chain=Ethereum"],
    sources: ["the Aave, Spark, Compound, Sky and Maker contracts, through PublicNode and dRPC"],
  },
  routes: {
    "/v1/yield": {
      params: { project: { required: true, max: 60 }, symbol: { required: true, max: 20 }, chain: { required: true, max: 60 } },
      handle: (params) => cache.get(JSON.stringify([params.project, params.symbol, params.chain]).toLowerCase(), 60_000, () => supplyYield(params)),
    },
  },
});
