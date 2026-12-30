import { createService } from "../../lib/service.js";
import { financials } from "./answer.js";

export default createService({
  about: { service: "Financial figures of companies and coins", paths: ["/v1/financials?asset=Apple&question=What%20was%20its%20revenue%20in%20fiscal%202025%3F"], sources: ["SEC EDGAR company facts", "CoinLore", "Chainlink price feeds", "Kraken", "Wikipedia"], notice: "Coin data provided by CoinLore. Text from Wikipedia is under CC BY-SA 4.0." },
  tellsRefusals: true,
  explains: "company accounts and market figures",
  reviews: { field: "company accounts and market figures", outs: ["asset", "metrics"] },
  kinds: { sentence: /\?|\s\S+\s\S+\s/, ticker: /^\$?[A-Z]{1,5}$/, ratio: /\bratio|margin|yield|p\/e\b/i, year: /\b20\d\d\b/, crypto: /\b(?:crypto|coin|token|bitcoin|ethereum)\b/i },
  routes: { "/v1/financials": { params: { asset: { required: true, max: 6000, multiline: true } }, reads: "asset", handle: (params) => financials(params) } },
});
