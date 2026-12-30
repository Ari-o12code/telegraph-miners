import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { checkPayment } from "./check.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Payment number check",
    paths: ["/v1/payment?bin=424242"],
    sources: ["published network ranges and check digit rules", "BIN List Data and binlist-data, both CC BY 4.0", "openIBAN", "GLEIF"],
    notice: "It checks form and issuer. Only the bank can say whether an account is open. Never send a full card number.",
  },
  explains: "card prefixes, IBANs, routing numbers and other payment identifiers",
  tellsRefusals: true,
  kinds: { iban: /\b[A-Z]{2}\d{2}\s?[A-Z0-9]{4}/i, routing: /\brouting\b|\baba\b/i, prefix: /(?<!\d)\d{6,8}(?!\d)/, long: /\d{12,19}/, swift: /\bswift\b|\bbic\b/i },
  routes: {
    "/v1/payment": {
      params: { bin: { required: true, max: 6000, multiline: true } },
      reads: "bin",
      handle: (params, env) => cache.get(JSON.stringify(params), 60 * 60_000, () => checkPayment(params, env.BINS)),
    },
  },
});
