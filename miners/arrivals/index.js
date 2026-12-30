import { createService } from "../../lib/service.js";
import { deliveryWindow } from "./window.js";

export default createService({
  about: { service: "Delivery windows", paths: ["/v1/window?carrier=FedEx%20Ground&route=Chicago%20to%20Miami"], sources: ["carriers' published service times", "GeoNames, CC BY 4.0, for distances"], notice: "Times are estimates. It does not track parcels." },
  explains: "parcel and freight delivery times",
  tellsRefusals: true,
  reviews: { field: "parcel and freight delivery times", outs: ["carrier", "transit_days_min", "transit_days_max"] },
  kinds: { sentence: /\?|\s\S+\s\S+\s/, dated: /\b20\d\d\b|\b(?:mon|tues|wednes|thurs|fri)day\b/i, postcode: /\b\d{5}\b/, sea: /\b(?:ocean|sea|container|port)\b/i },
  routes: {
    "/v1/window": {
      params: { carrier: { max: 2000, multiline: true }, route: { required: true, max: 6000, multiline: true } },
      reads: "route",
      handle: (params) => deliveryWindow(params),
    },
  },
});
