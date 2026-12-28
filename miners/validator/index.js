import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { validatorBalance } from "./beacon.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Ethereum validator records",
    paths: ["/v1/validator?validator_index=1000"],
    sources: ["an Ethereum beacon node run by PublicNode"],
  },
  routes: {
    "/v1/validator": {
      params: { validator_index: { required: true, max: 40 } },
      handle: (params) => cache.get(params.validator_index.toLowerCase(), 300_000, () => validatorBalance(params)),
    },
  },
});
