# Telegraph miners

Small services that answer single, checkable questions for the Telegraph network. Each one runs as its own Cloudflare Worker and has its own registration file.

| Miner | Path | Answers | Sources |
| --- | --- | --- | --- |
| `cve` | `/v1/cvss?cve_id=` | CVSS v3 base score of a CVE | NVD, CVE Program |
| `domain` | `/v1/dns?name=&record_type=` | Whether a DNS record exists | Cloudflare DNS and Google Public DNS |
| `domain` | `/v1/email?domain=&record_type=` | Whether a mail lookup succeeds, with SPF and DMARC | The same two resolvers |
| `certificate` | `/v1/certificate?host=` | Whether a TLS certificate is valid and trusted | A direct TLS connection |
| `rates` | `/v1/rate?rate=` | Published US interest rates, today or on a past date | Federal Reserve, New York Fed, US Treasury, Freddie Mac |
| `changes` | `/v1/patch?patch=` | Whether a change passed its build and tests | GitHub, or results in the question |
| `changes` | `/v1/regression?change=` | Whether a change broke a check that passed before | GitHub, or results in the question |
| `review` | `/v1/review?target=` | Findings and a verdict for a package, code or site | OSV.dev, pattern checks, response headers |
| `economy` | `/v1/indicator?indicator=&country=&year=` | Unemployment, inflation and GDP growth by country and year | World Bank |
| `mining` | `/v1/hashprice?block_height=` | Bitcoin hashprice at a block | mempool.space, blockstream.info |
| `company` | `/v1/company?company=&jurisdiction=` | Whether a company is active, with its register details | National registers of France, Norway, Finland and Czechia; GLEIF elsewhere |
| `airports` | `/v1/disruption?route_or_flight=` | Whether a US airport, route or flight's airports, or a London rail line, is disrupted now | FAA, adsbdb, VRS standing data, Transport for London |
| `chain` | `/v1/balance?address=&chain=&token=` | A wallet's coin or token balance | PublicNode, dRPC |
| `chain` | `/v1/transaction?tx_hash=&chain=` | Whether a transaction confirmed | The same two nodes |
| `chain` | `/v1/gas?chain=` | The current gas price | The same two nodes |
| `validator` | `/v1/validator?validator_index=` | An Ethereum validator's effective balance | A beacon node run by PublicNode |
| `vat` | `/v1/vat?vendor=&vat_number=` | Whether an EU VAT number is valid, and who holds it | European Commission VIES |
| `pools` | `/v1/liquidity?pool=&chain=` | Liquidity in a trading pool, by address or name | GeckoTerminal, DexScreener |
| `lending` | `/v1/yield?project=&symbol=&chain=` | Supply APY on Aave, Spark, Compound, Sky or Maker | The protocols' contracts |
| `power` | `/v1/price?node_or_zone=&interval_start=` | Day-ahead power price for one hour | CAISO, NYISO, energy-charts.info |
| `sensors` | `/v1/reading?sensor=&metric=` | Latest reading of a river gauge, tide station or ocean buoy | USGS, NOAA |
| `threats` | `/v1/url?url=` | Whether public threat lists flag a web address | Cloudflare DNS filter, OpenPhish |
| `threats` | `/v1/indicator?indicator=` | The same for an IP address, domain or file hash | SANS ISC, Spamhaus, Feodo Tracker, blocklist.de |
| `threats` | `/v1/hash?indicator=` | Whether a file hash is known malware | Team Cymru |
| `currency` | `/v1/fx?currency=` | Units of a currency for 1 US dollar, now | Coinbase, checked against the European Central Bank |

Every answer has a short `answer` sentence with the value first. When a source is down, two sources disagree or a question is out of scope, the service returns an error that says so. It does not guess.

```sh
curl "https://miner-cve.plain-checks.workers.dev/v1/cvss?cve_id=CVE-2021-44228"
```

Each miner describes itself at `/openapi.json` and reports its health at `/health`. The addresses are in each `registration.yaml`.

## Run the tests

Needs Node 22 or later.

```sh
npm ci
npm test
npm run check
```

`npm test` includes runs inside `workerd`, the Workers runtime. No test calls a live source. `npm run live` does: it asks the miners real questions and checks the answers. Add a miner's name to run only that one, for example `npm run live -- rates`. Add `--deployed` to ask the deployed miners instead.

## Deploy

Cloudflare builds `cve`, `domain`, `rates`, `changes` and `review` on each push to `main`. The deploy workflow handles the rest. It runs the tests first, deploys one miner at a time, and goes back to the previous version when a miner stops answering. It needs two repository secrets: `CLOUDFLARE_API_TOKEN`, limited to Workers in one account, and `CLOUDFLARE_ACCOUNT_ID`.

To deploy one miner by hand and set the two optional keys:

```sh
npx wrangler deploy -c miners/vat/wrangler.jsonc
npx wrangler secret put NVD_API_KEY -c miners/cve/wrangler.jsonc
npx wrangler secret put GITHUB_TOKEN -c miners/changes/wrangler.jsonc
```

The NVD key is optional. Without it, NVD allows fewer calls. The GitHub token needs read access to public repositories and nothing else. GitHub allows 60 requests an hour without one and 5,000 with one. Each `registration.yaml` holds the deployed address. Run `npm run check -- --ready` before you register one.

The network reads each registration file from a public address. `npm run files -- --write` copies the current files to `registrations/public`, and the deploy workflow hosts them. The file name carries the file's hash, so a changed file gets a new address and a registered one stays as it was. Keep a file there for as long as its miner is registered.

## Security

- Inputs are length-limited and checked before use. Unknown fields are ignored.
- Data comes from a fixed list of hosts, over HTTPS, with redirects refused and time and size limits.
- The certificate check resolves the host first and refuses private and reserved addresses.
- Each caller is limited to 120 requests a minute, and each miner to 300, per Cloudflare location. The limits are approximate.
- `changes` checks that a repository is public on every lookup, so it never describes a private one.
- Requests are not logged or stored. Error messages never include internal details.

## Limits

- `certificate` can't check certificates for hosts on Cloudflare's own network, because Workers can't open direct connections to it. It says it can't tell.
- `rates` covers US rates only and gives no forecasts. It needs a full date for past values. For a past day, the prime and discount rates come from the Fed's weekly averages, so it can't answer for a week in which they changed.
- `changes` reads the results GitHub recorded. When GitHub has none, it reads exit codes and pass or fail counts written in the question. It does not run any code itself.
- `review` reads one package and version at a time, and does not read a contract from its address. It finds published advisories and common patterns. A clean result is not proof of safety. For a site, it reads the home page's headers and tests nothing else.
- `economy` gives yearly figures only, usually a year or more behind.
- `company` reads the national register in four countries. Elsewhere it covers companies that hold a Legal Entity Identifier. When it finds none, it says that this is no proof the company is unregistered.
- `airports` shows airport-wide delays. For a flight it finds the usual route and checks both airports, but it can't see that flight's own delay.
- `chain` reads the chains listed in `miners/chain/chains.js`. It knows common tokens by symbol and any other by its contract address.
- `vat` depends on each country's register, and some are down at times. Germany and Spain don't share the holder's name.
- `pools` picks the deepest pool when several fit a name. It refuses when two different tokens share that name.
- `lending` leaves out reward tokens.
- `power` covers California nodes, New York zones and most European bidding zones. European prices are converted from euros at the European Central Bank's daily rate.
- `sensors` needs a station number. Readings are provisional.
- `threats` reports what public lists say. An address on no list is not proven safe.

## Notices

This product uses the NVD API but is not endorsed or certified by the NVD.

Rates are repeated from the Federal Reserve Board, the Federal Reserve Bank of New York, the US Treasury and Freddie Mac's Primary Mortgage Market Survey, and may be revised by them. None of them endorses this service or is liable for its use.

Economic figures are from the World Bank's World Development Indicators, under CC BY 4.0. Company records are from the GLEIF Global LEI Index. Airport status is from the Federal Aviation Administration. London line status is powered by TfL Open Data. European power prices are from energy-charts.info, under CC BY 4.0. None of them endorses this service.
