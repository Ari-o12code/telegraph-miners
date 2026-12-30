import { createService } from "../../lib/service.js";
import { serviceability } from "./check.js";

export default createService({
  about: { service: "Carrier coverage", paths: ["/v1/coverage?carrier=UPS&area=60614"], sources: ["carriers' published service areas and alerts", "GeoNames, CC BY 4.0, for places"], notice: "Coverage is by country, state and address type. It does not look up single streets." },
  explains: "where carriers deliver",
  tellsRefusals: true,
  reviews: { field: "where parcel carriers deliver", outs: ["carrier", "area", "serviceable"] },
  kinds: { sentence: /\?|\s\S+\s\S+\s/, zip: /\b\d{5}\b/, box: /\bbox\b/i, military: /\b[AFD]PO\b/, foreign: /\b[A-Z]{1,2}\d/ },
  routes: {
    "/v1/coverage": {
      params: { area: { required: true, max: 6000, multiline: true }, carrier: { max: 2000, multiline: true } },
      reads: "area",
      handle: (params) => serviceability(params),
    },
  },
});
