import { createService } from "../../lib/service.js";
import { judgeAccount } from "./account.js";

export default createService({
  about: { service: "Social bot detection", paths: ["/v1/account?account=dependabot%5Bbot%5D%20on%20GitHub"], sources: ["GitHub", "Mastodon", "Wikipedia", "Bluesky", "signs in the description"], notice: "Accounts on other networks are judged from what the request says about them." },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, handle: /@\w/, link: /https?:/i, digits: /\d/ },
  routes: { "/v1/account": { params: { account: { required: true, max: 6000, multiline: true } }, reads: "account", handle: (params) => judgeAccount(params) } },
});
