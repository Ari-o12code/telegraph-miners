import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { audit } from "./review.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Smart contract audit",
    paths: ["/v1/audit?contract=0x5a98fcbea516cf06857215779fd812ca3bef1b32"],
    sources: ["Sourcify", "pattern checks", "a language model"],
    notice: "A clean result is not proof of safety.",
  },
  tellsRefusals: true,
  kinds: { address: /\b0x[0-9a-f]{40}\b/i, source: /\bcontract\s+\w+|\bfunction\s/, sentence: /\?/ },
  routes: {
    "/v1/audit": {
      params: { contract: { required: true, max: 6000, multiline: true } },
      reads: "contract",
      handle: (params, env) => cache.get(JSON.stringify(params), 30 * 60_000, () => audit(params, env.AI)),
    },
  },
});
