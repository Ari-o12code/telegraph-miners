import { createService } from "../../lib/service.js";
import { screen } from "./screen.js";

export default createService({
  about: { service: "Sanctions list name check", paths: ["/v1/screen?name=Rosneft"], sources: ["US Treasury OFAC", "UN Security Council", "European Commission", "UK Sanctions List, under the Open Government Licence v3.0", "Global Affairs Canada"], notice: "Reports name matches only. A match does not show that it is the same person, and no match does not prove anyone is clear." },
  tellsRefusals: true,
  explains: "sanctions lists and screening",
  kinds: { sentence: /\?|\s\S+\s\S+\s\S+\s/, digits: /\d/, other_script: /[^\u0000-\u024f\u2000-\u206f]/ },
  routes: {
    "/v1/screen": {
      params: { name: { required: true, max: 400 } },
      reads: "name",
      handle: (params, env) => screen(params, env),
    },
  },
});
