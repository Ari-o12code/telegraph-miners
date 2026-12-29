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
  tellsRefusals: true,
  explains: "blockchain validators and staking",
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/validator": {
      reads: "validator_index",
      params: { validator_index: { required: true, max: 200 } },
      handle: (params) => cache.get(params.validator_index.toLowerCase(), 300_000, () => validatorBalance(params)),
    },
  },
});
