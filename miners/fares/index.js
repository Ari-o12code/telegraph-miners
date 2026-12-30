import { createService } from "../../lib/service.js";
import { fareRule } from "./rules.js";

export default createService({
  about: { service: "Fare rules", paths: ["/v1/fare?fare=Delta%20Main%20Basic"], sources: ["airlines' published fare conditions", "US Department of Transportation refund rules"], notice: "The conditions on the booking decide. Fees change." },
  explains: "airline fare rules, change fees and refunds",
  tellsRefusals: true,
  reviews: { field: "airline fare rules, change fees and refunds", outs: ["refundable", "change_fee"] },
  kinds: { sentence: /\?|\s\S+\s\S+\s/, basic: /\bbasic\b/i, money: /[$£€]|\bUSD\b/, code: /\b[A-Z]{2,}\d{1,2}[A-Z]{2}\b/ },
  routes: {
    "/v1/fare": {
      params: { fare: { required: true, max: 6000, multiline: true } },
      reads: "fare",
      handle: (params) => fareRule(params),
    },
  },
});
