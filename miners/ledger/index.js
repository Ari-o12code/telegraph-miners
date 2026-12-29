import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { reconcile } from "./reconcile.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Invoice and ledger reconciliation",
    paths: ["/v1/reconcile?invoice=INV-1001%20total%20%241%2C250.00&ledger=INV-1001%20paid%20%241%2C200.00"],
    sources: ["the records you send", "a language model that reads them out", "sums done in code"],
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, json: /[{[]/, money: /[$€£₦]|\b(?:USD|EUR|GBP|NGN)\b/, lines: /\n/ },
  routes: {
    "/v1/reconcile": {
      params: { invoice: { required: true, max: 6000, multiline: true }, ledger: { max: 6000, multiline: true } },
      reads: "invoice",
      handle: (params, env) => cache.get(JSON.stringify(params), 10 * 60_000, () => reconcile(params, env.AI)),
    },
  },
});
