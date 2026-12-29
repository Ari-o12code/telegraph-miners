import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { dayAheadPrice } from "./prices.js";

const cache = new TtlCache();
// A published day-ahead price doesn't change.
const keep = (key, work) => cache.get(key, 12 * 3_600_000, work);

export default createService({
  about: {
    service: "Day-ahead power prices",
    paths: ["/v1/price?node_or_zone=TH_NP15_GEN-APND&interval_start=2026-12-28T18:00:00Z"],
    sources: ["CAISO OASIS", "NYISO", "ERCOT", "MISO", "ISO New England", "SPP", "Bundesnetzagentur | SMARD.de (CC BY 4.0)", "Energi Data Service", "Elpriset just nu", "Hva koster strømmen", "energy-charts.info (CC BY 4.0)", "European Central Bank, through Frankfurter"],
  },
  tellsRefusals: true,
  explains: "electricity prices and grids",
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/price": {
      params: { node_or_zone: { required: true, max: 300 }, interval_start: { required: true, max: 300 } },
      reads: "node_or_zone",
      handle: (params) => dayAheadPrice(params, keep),
    },
  },
});
