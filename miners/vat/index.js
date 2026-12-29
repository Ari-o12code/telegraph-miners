import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { checkVat } from "./vies.js";

const MINUTE = 60_000;
const cache = new TtlCache();

export default createService({
  about: {
    service: "EU VAT number check",
    paths: ["/v1/vat?vendor=Danone&vat_number=FR27552032534"],
    sources: ["European Commission VIES"],
    notice: "Covers EU countries and Northern Ireland. The European Commission does not endorse this service.",
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/vat": {
      params: { vendor: { required: true }, vat_number: { required: true, max: 200 } },
      handle: (params) => cache.get(JSON.stringify([params.vendor, params.vat_number]), ({ valid }) => (valid ? 60 : 10) * MINUTE, () => checkVat(params)),
    },
  },
});
