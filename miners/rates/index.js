import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { quote } from "./rates.js";
import { SOURCES } from "./sources.js";

const cache = new TtlCache({ maxEntries: 10 });
const loadSource = (key) => cache.get(key, 15 * 60_000, SOURCES[key].load);
const past = new TtlCache({ maxEntries: 40 });
const loadPast = (key, load) => past.get(key, 60 * 60_000, load);

export default createService({
  about: {
    service: "Published US interest rates",
    paths: ["/v1/rate?rate=US%20bank%20prime%20loan%20rate", "/v1/rate?rate=SOFR%20on%202025-03-04"],
    sources: [...Object.values(SOURCES).map((source) => source.name), "US Treasury daily par yield curve", "US Treasury Fiscal Data, average interest rates", "FRED", "European Central Bank", "Bank of England", "Bank of Canada", "Bank for International Settlements", "World Bank"],
    notice:
      "Rates are repeated from the sources named above and may be revised by them. The Federal Reserve Bank of New York and Freddie Mac do not endorse this service and are not liable for its use.",
  },
  tellsRefusals: true,
  explains: "interest rates and loans",
  kinds: { mortgage: /mortgage/i, treasury: /treasur|t-?bill/i, loan: /\bloan|credit card|auto\b/i, overnight: /sofr|effr|obfr|sonia|corra|str\b/i, central_bank: /central bank|policy rate|bank of|ecb|fed\b|reserve/i, prime: /prime/i, dated: /\b(?:19|20)\d\d\b/, sentence: /\?|\bwhat\b/i },
  routes: {
    "/v1/rate": {
      params: { rate: { required: true, max: 1000, multiline: true } },
      reads: "rate",
      handle: ({ rate }) => quote(rate, loadSource, loadPast),
    },
  },
});
