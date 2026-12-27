import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { checkTravel } from "./status.js";

const MINUTE = 60_000;
const cache = new TtlCache({ maxEntries: 1 });
const cached = (load) => cache.get("status", MINUTE, load);

export default createService({
  about: {
    service: "US airport disruption",
    paths: ["/v1/disruption?route_or_flight=ATL", "/v1/disruption?route_or_flight=JFK-LAX"],
    sources: ["FAA National Airspace System status"],
    notice: "Shows the FAA's airport-wide delays, not single flights. The FAA does not endorse this service.",
  },
  routes: {
    "/v1/disruption": {
      params: { route_or_flight: { required: true } },
      handle: ({ route_or_flight }) => checkTravel(route_or_flight, cached),
    },
  },
});
