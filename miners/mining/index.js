import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { answer } from "./answer.js";
import { hashpriceAt } from "./hashprice.js";

const HOUR = 3_600_000;
const SETTLED_MS = 6 * HOUR;
const cache = new TtlCache();
// A new block can still be replaced, so keep it only briefly.
const keepFor = ({ block_time }) => (Date.now() - Date.parse(block_time) > SETTLED_MS ? 24 * HOUR : HOUR / 30);

export default createService({
  about: {
    service: "Bitcoin hashprice",
    paths: ["/v1/hashprice?block_height=840000", "/v1/hashprice?block_height=latest"],
    sources: ["mempool.space", "blockstream.info", "blockchain.info", "Coinbase"],
    formula: "block reward in sats x 86,400 s x 10^15 H/s / (difficulty x 2^32)",
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/hashprice": {
      reads: "block_height",
      params: { block_height: { required: true, max: 6000 } },
      handle: (params) => answer(params, (height) => cache.get(height, keepFor, () => hashpriceAt(height))),
    },
  },
});
