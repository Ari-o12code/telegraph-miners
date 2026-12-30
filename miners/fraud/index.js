import { createService } from "../../lib/service.js";
import { detectFraud } from "./detect.js";

export default createService({
  about: { service: "Fraud detection", paths: ["/v1/fraud?subject=Your%20parcel%20is%20held.%20Pay%20a%201.99%20fee%20at%20this%20link%20within%2024%20hours"], sources: ["signs of about 20 known schemes", "Wikipedia, for documented cases"], notice: "No sign of fraud is not proof that a message is honest." },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, money: /[$£€]\s?\d/, short: /^.{1,40}$/ },
  routes: { "/v1/fraud": { params: { subject: { required: true, max: 6000, multiline: true } }, reads: "subject", handle: (params) => detectFraud(params) } },
});
