import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { checkVat } from "./vies.js";

const MINUTE = 60_000;
const cache = new TtlCache();

export default createService({
  about: {
    service: "EU VAT number check",
    paths: ["/v1/vat?vendor=Danone&vat_number=FR27552032534"],
    sources: ["European Commission VIES", "Brønnøysund Register Centre (NLOD)"],
    notice: "Covers EU countries, Northern Ireland and Norway. The European Commission does not endorse this service.",
  },
  tellsRefusals: true,
  explains: "VAT numbers and business checks",
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/vat": {
      params: { vendor: { required: true, max: 300 }, vat_number: { required: true, max: 300 } },
      reads: "vat_number",
      handle: (params) => cache.get(JSON.stringify([params.vendor, params.vat_number, params.question]), ({ valid }) => (valid ? 60 : 10) * MINUTE, () => checkVat(params)),
    },
  },
});
