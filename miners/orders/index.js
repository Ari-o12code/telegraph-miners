import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { verifyOrder } from "./verify.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Purchase order check",
    paths: ["/v1/order?po_number=70CMSD26P00000125&vendor=TEEL"],
    sources: ["USAspending for US federal orders", "the details in the request, read by a language model"],
    notice: "A private order can only be confirmed by the buyer that issued it.",
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, federal: /\b[A-Z0-9]{13,17}\b/, money: /[$€£₦]|\b(?:USD|EUR|GBP|NGN)\b/ },
  routes: {
    "/v1/order": {
      params: { po_number: { required: true, max: 6000, multiline: true }, vendor: { max: 400 } },
      reads: "po_number",
      handle: (params, env) => cache.get(JSON.stringify(params), 30 * 60_000, () => verifyOrder(params, env.AI)),
    },
  },
});
