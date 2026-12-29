import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { locate } from "./locate.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "IP address location",
    paths: ["/v1/locate?ip=8.8.8.8"],
    sources: ["IPinfo", "ipapi.is", "ipwho.is", "IP Geolocation by DB-IP, https://db-ip.com", "MaxMind GeoLite, by GeoJS", "country.is"],
    notice: "A location is the network's, often right to the city and never to a street or a person.",
  },
  tellsRefusals: true,
  explains: "IP addresses and geolocation",
  kinds: { sentence: /\?|\s\S+\s\S+\s/, v4: /(?:\d{1,3}\.){3}\d{1,3}/, v6: /[0-9a-f]*:[0-9a-f]*:/i },
  routes: {
    "/v1/locate": {
      params: { ip: { required: true, max: 2000 } },
      reads: "ip",
      handle: (params, env) => cache.get(JSON.stringify([params.ip, params.question]), 60 * 60_000, () => locate(params, env.PLACES)),
    },
  },
});
