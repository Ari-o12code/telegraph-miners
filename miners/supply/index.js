import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { totalSupply } from "./count.js";

const cache = new TtlCache();

export default createService({
  about: { service: "Token total supply", paths: ["/v1/supply?token=UNI%20on%20Ethereum"], sources: ["public blockchain nodes, PublicNode and dRPC first", "mempool.space and Blockstream", "token addresses from the Uniswap default token list"] },
  tellsRefusals: true,
  explains: "token supply on blockchains",
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/supply": {
      params: { token: { required: true, max: 300 } },
      reads: "token",
      handle: (params) => cache.get(JSON.stringify([params.token.trim(), params.question]), 20_000, () => totalSupply(params)),
    },
  },
});
