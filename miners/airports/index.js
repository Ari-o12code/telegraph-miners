import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { checkTravel } from "./status.js";

const MINUTE = 60_000;
const cache = new TtlCache();
const cached = (key, load) => cache.get(key, key.startsWith("route ") ? 60 * MINUTE : MINUTE, load);

export default createService({
  about: {
    service: "Travel disruption",
    paths: ["/v1/disruption?route_or_flight=ATL", "/v1/disruption?route_or_flight=DL404", "/v1/disruption?route_or_flight=Victoria%20line"],
    sources: ["FAA National Airspace System status", "adsbdb and VRS standing data for flight routes", "Transport for London"],
    notice: "Shows airport-wide delays in the US and line status in London, not the delay of one flight. The FAA and TfL do not endorse this service. Powered by TfL Open Data.",
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/disruption": {
      reads: "route_or_flight",
      params: { route_or_flight: { required: true } },
      handle: ({ route_or_flight }) => checkTravel(route_or_flight, cached),
    },
  },
});
