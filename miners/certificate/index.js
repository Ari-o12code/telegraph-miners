import { connect } from "cloudflare:sockets";
import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { checkCertificate } from "../domain/certificate.js";
import { fromLogs, withDates } from "./logs.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "TLS certificate check",
    paths: ["/v1/certificate?host=example.com"],
    sources: ["a direct TLS connection to the host", "public certificate logs, through Cert Spotter, for hosts behind Cloudflare"],
  },
  tellsRefusals: true,
  explains: "TLS certificates",
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/certificate": {
      reads: "host",
      params: { host: { required: true } },
      handle: ({ host }) => cache.get(host.toLowerCase(), 5 * 60_000, () => checkCertificate(connect, host, fromLogs).then((found) => withDates(found))),
    },
  },
});
