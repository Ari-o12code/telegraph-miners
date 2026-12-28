import { connect } from "cloudflare:sockets";
import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { checkCertificate } from "../domain/certificate.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "TLS certificate check",
    paths: ["/v1/certificate?host=example.com"],
    sources: ["a direct TLS connection to the host"],
    notice: "Can't check hosts on Cloudflare's own network, and says so.",
  },
  routes: {
    "/v1/certificate": {
      params: { host: { required: true } },
      handle: ({ host }) => cache.get(host.toLowerCase(), 5 * 60_000, () => checkCertificate(connect, host)),
    },
  },
});
