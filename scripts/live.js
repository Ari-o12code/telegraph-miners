// Ask each miner real questions against its live sources. The domain miner needs Workers sockets, so it is left out.
const limits = { limit: async () => ({ success: true }) };
const env = { CALLER_LIMIT: limits, TOTAL_LIMIT: limits, GITHUB_TOKEN: process.env.GITHUB_TOKEN };
const near = (wanted, within) => (value) => Math.abs(value - wanted) <= within;
const between = (low, high) => (value) => value >= low && value <= high;
const is = (wanted) => (value) => value === wanted;

// miner, path, parameters, field, test. A number in place of the field is the status a refusal should have.
const CASES = [
  ["economy", "/v1/indicator", { indicator: "unemployment rate", country: "Nigeria", year: "2023" }, "rate_pct", between(1, 10)],
  ["economy", "/v1/indicator", { indicator: "unemployment rate", country: "US", year: "2020" }, "rate_pct", near(8.05, 0.1)],
  ["economy", "/v1/indicator", { indicator: "unemployment rate", country: "Germany" }, "rate_pct", between(2, 6)],
  ["economy", "/v1/indicator", { indicator: "inflation", country: "Japan", year: "2022" }, "rate_pct", near(2.5, 0.1)],
  ["economy", "/v1/indicator", { indicator: "unemployment rate", country: "World", year: "2019" }, "rate_pct", between(4, 7)],
  ["economy", "/v1/indicator", { indicator: "Unemployment, total (% of total labor force) (modeled ILO estimate)", country: "ZAF", year: "2021" }, "rate_pct", between(25, 40)],
  ["economy", "/v1/indicator", { indicator: "unemployment rate", country: "Euro area", year: "2015" }, "rate_pct", between(9, 12)],
  ["economy", "/v1/indicator", { indicator: "unemployment rate", country: "Türkiye", year: "2022" }, "rate_pct", between(8, 13)],
  ["mining", "/v1/hashprice", { block_height: "840000" }, "reward_sats", between(3_125_000_001, 5_000_000_000)],
  ["mining", "/v1/hashprice", { block_height: "630000" }, "hashprice_sats_per_ph_day", near(894318.07, 0.01)],
  ["mining", "/v1/hashprice", { block_height: "100000" }, "subsidy_sats", is(5_000_000_000)],
  ["mining", "/v1/hashprice", { block_height: "99999999" }, 404],
  ["company", "/v1/company", { company: "Tesco PLC", jurisdiction: "United Kingdom" }, "active", is(true)],
  ["company", "/v1/company", { company: "Tesco Treasury Services PLC", jurisdiction: "GB" }, "active", is(false)],
  ["company", "/v1/company", { company: "Apple Inc.", jurisdiction: "California" }, "active", is(true)],
  ["company", "/v1/company", { company: "Siemens Aktiengesellschaft", jurisdiction: "Germany" }, "active", is(true)],
  ["company", "/v1/company", { company: "Microsoft Corporation", jurisdiction: "Washington" }, "active", is(true)],
  ["company", "/v1/company", { company: "Dangote Cement Plc", jurisdiction: "Nigeria" }, "active", is(true)],
  ["company", "/v1/company", { company: "Shell plc", jurisdiction: "United Kingdom" }, "active", is(true)],
  ["company", "/v1/company", { company: "Alphabet Inc.", jurisdiction: "Delaware" }, "active", is(true)],
  ["company", "/v1/company", { company: "Amazon.com, Inc.", jurisdiction: "Delaware" }, "active", is(true)],
  ["company", "/v1/company", { company: "Nestlé S.A.", jurisdiction: "Switzerland" }, "active", is(true)],
  ["company", "/v1/company", { company: "Volkswagen AG", jurisdiction: "Germany" }, "active", is(true)],
  ["company", "/v1/company", { company: "SAP SE", jurisdiction: "Germany" }, "active", is(true)],
  ["company", "/v1/company", { company: "Toyota Motor Corporation", jurisdiction: "Japan" }, "active", is(true)],
  ["company", "/v1/company", { company: "Samsung Electronics Co., Ltd.", jurisdiction: "South Korea" }, "active", is(true)],
  ["company", "/v1/company", { company: "Barclays Bank PLC", jurisdiction: "GB" }, "active", is(true)],
  ["company", "/v1/company", { company: "Unilever PLC", jurisdiction: "England and Wales" }, "active", is(true)],
  ["company", "/v1/company", { company: "LVMH Moet Hennessy Louis Vuitton", jurisdiction: "France" }, "active", is(true)],
  ["company", "/v1/company", { company: "JPMorgan Chase & Co.", jurisdiction: "Delaware" }, "active", is(true)],
  ["company", "/v1/company", { company: "Safaricom PLC", jurisdiction: "Kenya" }, "active", is(true)],
  ["company", "/v1/company", { company: "Zenith Bank Plc", jurisdiction: "Nigeria" }, "active", is(true)],
  ["company", "/v1/company", { company: "Reliance Industries Limited", jurisdiction: "India" }, "active", is(true)],
  ["company", "/v1/company", { company: "Tesla, Inc.", jurisdiction: "Texas, USA" }, "active", is(true)],
  ["company", "/v1/company", { company: "BHP Group Limited", jurisdiction: "Australia" }, "active", is(true)],
  ["company", "/v1/company", { company: "Royal Bank of Canada", jurisdiction: "Canada" }, "active", is(true)],
  ["company", "/v1/company", { company: "Bayerische Motoren Werke AG", jurisdiction: "Germany" }, "active", is(true)],
  ["company", "/v1/company", { company: "Sony Group Corporation", jurisdiction: "Japan" }, "active", is(true)],
  ["company", "/v1/company", { company: "Petroleo Brasileiro S.A. Petrobras", jurisdiction: "Brazil" }, "active", is(true)],
  ["company", "/v1/company", { company: "MTN Group Limited", jurisdiction: "South Africa" }, "active", is(true)],
  ["company", "/v1/company", { company: "Toyota Motor Corporation", jurisdiction: "JP" }, "incorporated", is("1937-08-27")],
  ["company", "/v1/company", { company: "Totally Invented Widgets Ltd", jurisdiction: "UK" }, 404],
  ["airports", "/v1/disruption", { route_or_flight: "ATL" }, "disrupted", (value) => typeof value === "boolean"],
  ["airports", "/v1/disruption", { route_or_flight: "New York JFK to San Francisco" }, "disrupted", (value) => typeof value === "boolean"],
  ["airports", "/v1/disruption", { route_or_flight: "UA123" }, 422],
  ["chain", "/v1/balance", { address: "vitalik.eth", chain: "ethereum" }, "address", is("0xd8da6bf26964af9d7eed9e03e53415d37aa96045")],
  ["chain", "/v1/balance", { address: "0x00000000219ab540356cBB839Cbe05303d7705Fa", chain: "ethereum" }, "balance", (value) => value > 50_000_000],
  ...Object.entries({ ethereum: ["USDC", "USDT", "DAI", "WETH", "WBTC", "LINK", "UNI", "AAVE", "SHIB", "PEPE", "STETH", "LDO", "ENS", "PYUSD"], base: ["USDC", "WETH", "CBBTC"], arbitrum: ["USDC", "USDT", "ARB", "WETH"], optimism: ["USDC", "OP", "WETH"], polygon: ["USDC", "USDT", "WETH"], bsc: ["USDT", "USDC", "CAKE"], avalanche: ["USDC", "USDT"] })
    .flatMap(([chain, tokens]) => tokens.map((token) => ["chain", "/v1/balance", { address: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", chain, token }, "balance", (value) => value >= 0])),
  ["chain", "/v1/transaction", { tx_hash: "0x88df016429689c079f3b2f6ad39fa052532c56795b733da78a91ebe6a713944b", chain: "ethereum" }, "block_number", is(6139707)],
  ["chain", "/v1/transaction", { tx_hash: `0x${"12".repeat(32)}`, chain: "ethereum" }, "status", is("not_found")],
  ...["ethereum", "base", "arbitrum", "optimism", "polygon", "bsc", "avalanche", "gnosis", "sepolia"].map((chain) => ["chain", "/v1/gas", { chain }, "gas_price_gwei", (value) => value > 0]),
  ["chain", "/v1/validator", { validator_index: "1000" }, "effective_balance", (value) => value >= 0],
  ["chain", "/v1/validator", { validator_index: "100000" }, "effective_balance", is(0)],
  ["chain", "/v1/validator", { validator_index: "777" }, "effective_balance", (value) => value >= 0],
  ["cve", "/v1/cvss", { cve_id: "CVE-2021-44228" }, "cvss_score", is(10)],
  ["rates", "/v1/rate", { rate: "10-year Treasury yield on 2020-03-05" }, "rate_pct", is(0.92)],
  ["rates", "/v1/rate", { rate: "10-year TIPS yield on 2020-03-05" }, "rate_pct", is(-0.48)],
  ["rates", "/v1/rate", { rate: "SOFR on 2025-03-04" }, "rate_pct", is(4.33)],
  ["rates", "/v1/rate", { rate: "30-year fixed mortgage rate on 2021-01-07" }, "rate_pct", is(2.65)],
  ["rates", "/v1/rate", { rate: "average interest rate on Treasury bills in June 2025" }, "rate_pct", is(4.306)],
  ["rates", "/v1/rate", { rate: "US bank prime loan rate" }, "rate_pct", between(3, 12)],
  ["rates", "/v1/rate", { rate: "10-year Treasury yield" }, "rate_pct", between(0, 12)],
  ["review", "/v1/review", { target: "is npm lodash 4.17.15 safe to use" }, "vulnerability_count", (value) => value >= 1],
  ["review", "/v1/review", { target: "does CVE-2021-44228 affect maven org.apache.logging.log4j:log4j-core 2.14.1" }, "vulnerability_count", (value) => value >= 1],
  ["changes", "/v1/patch", { patch: "https://github.com/expressjs/express/commit/43fca52d28a422c8be48fd489cbd4f2d6152bab6" }, "passed", is(true)],
  ["changes", "/v1/patch", { patch: "nodejs/undici f7e9def7a4e70b2db8e5cc1b8c0d0ce544680f86" }, "passed", is(false)],
];

const only = process.argv[2];
let bad = 0;
for (const [miner, path, params, field, passes] of CASES) {
  if (only && miner !== only) continue;
  const { default: service } = await import(`../miners/${miner}/index.js`);
  const started = Date.now();
  const response = await service.fetch(new Request(`https://miner.test${path}?${new URLSearchParams(params)}`), env);
  const body = await response.json();
  const good = typeof field === "number" ? response.status === field : response.status === 200 && passes(body[field]);
  if (!good) bad += 1;
  console.log(`${good ? "ok  " : "FAIL"} ${miner} ${JSON.stringify(params)} ${response.status} ${Date.now() - started} ms ${typeof field === "number" ? "" : `${field}=${body[field]}`} | ${body.answer ?? body.error}`);
}
console.log(bad ? `${bad} failed` : "all passed");
process.exitCode = bad ? 1 : 0;
