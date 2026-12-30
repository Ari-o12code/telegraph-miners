import { createService } from "../../lib/service.js";
import { returnPolicy } from "./policy.js";

export default createService({
  about: { service: "Return policies", paths: ["/v1/returns?retailer=Target"], sources: ["retailers' published return policies, as listed by shopping guides in December 2026"], notice: "Policies change. The receipt and the shop's own page decide." },
  explains: "shops' return policies",
  tellsRefusals: true,
  reviews: { field: "shops' return policies", outs: ["retailer", "return_window_days"] },
  kinds: { sentence: /\?|\s\S+\s\S+\s/, dated: /\b20\d\d\b|\bago\b/i, compared: /\b(?:or|vs|than)\b/i, receipt: /\breceipt/i, goods: /\belectronics?|\bphone|\blaptop|\btv\b/i },
  routes: {
    "/v1/returns": {
      params: { retailer: { required: true, max: 6000, multiline: true } },
      reads: "retailer",
      handle: (params) => returnPolicy(params),
    },
  },
});
