import { connect } from "cloudflare:sockets";
import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { checkCertificate } from "./certificate.js";
import { lookUpRecord } from "./dns.js";
import { checkEmail } from "./email.js";

const MINUTE = 60_000;
const cache = new TtlCache();
const key = (...parts) => JSON.stringify(parts.map((part) => part.toLowerCase()));

export default createService({
  about: {
    service: "Domain and mail trust",
    paths: ["/v1/dns?name=example.com&record_type=MX", "/v1/email?domain=example.com&record_type=MX", "/v1/certificate?host=example.com"],
    sources: ["Cloudflare DNS", "Google Public DNS", "a direct TLS connection to the host"],
  },
  routes: {
    "/v1/dns": {
      params: { name: { required: true }, record_type: { required: true, max: 32 } },
      handle: ({ name, record_type }) => cache.get(key("dns", name, record_type), MINUTE, () => lookUpRecord(name, record_type)),
    },
    "/v1/email": {
      params: { domain: { required: true }, record_type: { required: true, max: 32 } },
      handle: ({ domain, record_type }) => cache.get(key("email", domain, record_type), MINUTE, () => checkEmail(domain, record_type)),
    },
    "/v1/certificate": {
      params: { host: { required: true } },
      handle: ({ host }) => cache.get(key("certificate", host), 5 * MINUTE, () => checkCertificate(connect, host)),
    },
  },
});
