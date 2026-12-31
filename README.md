# Telegraph miners

Small services that answer single, checkable questions for the Telegraph network. Each one runs as its own Cloudflare Worker and has its own registration file.

| Miner | Path | Answers | Sources |
| --- | --- | --- | --- |
| `cve` | `/v1/cvss?cve_id=` | CVSS v3 base score of a CVE | NVD, CVE Program |
| `domain` | `/v1/dns?name=&record_type=` | Whether a DNS record exists | Cloudflare DNS and Google Public DNS |
| `domain` | `/v1/email?domain=&record_type=` | Whether a mail lookup succeeds, with SPF and DMARC | The same two resolvers |
| `certificate` | `/v1/certificate?host=` | Whether a TLS certificate is valid and trusted | A direct TLS connection, or the public certificate logs for hosts behind Cloudflare |
| `rates` | `/v1/rate?rate=` | Published interest rates, today or for a past day, month or year | Federal Reserve, New York Fed, US Treasury, Freddie Mac, FRED, US Department of Education, European Central Bank, Bank of England, Bank of Canada, BIS, World Bank |
| `changes` | `/v1/patch?patch=` | Whether a change passed its build and tests | GitHub, GitLab, or the question's own text |
| `changes` | `/v1/regression?change=` | Whether a change broke something that worked before | GitHub, GitLab, or the question's own text |
| `review` | `/v1/review?target=` | Findings and a verdict for packages, code, a contract, a repository or a site | OSV.dev, deps.dev, Sourcify, OpenSSF Scorecard, response headers, a language model |
| `economy` | `/v1/indicator?indicator=&country=&year=` | Close to 50 yearly figures by country, from GDP, inflation and trade to population, and monthly unemployment | World Bank, FRED |
| `mining` | `/v1/hashprice?block_height=` | Bitcoin hashprice at a block or on a day | mempool.space, blockstream.info, blockchain.info, Coinbase |
| `company` | `/v1/company?company=&jurisdiction=` | Whether a company is active, with its register details | National registers of France, Norway, Finland and Czechia; GLEIF elsewhere |
| `airports` | `/v1/disruption?route_or_flight=` | Whether a US airport, route or flight's airports, or a London rail line, is disrupted now | FAA, adsbdb, VRS standing data, Transport for London |
| `chain` | `/v1/balance?address=&chain=&token=` | A wallet's coin or token balance, on Ethereum chains, Bitcoin or Solana | PublicNode, dRPC and other public nodes, mempool.space, blockstream.info |
| `chain` | `/v1/transaction?tx_hash=&chain=` | Whether a transaction confirmed | The same sources |
| `chain` | `/v1/gas?chain=` | The current gas price | The same sources |
| `validator` | `/v1/validator?validator_index=` | An Ethereum validator's effective balance | A beacon node run by PublicNode |
| `vat` | `/v1/vat?vendor=&vat_number=` | Whether an EU or Norwegian VAT number is valid, and who holds it | European Commission VIES, Brønnøysund Register Centre |
| `pools` | `/v1/liquidity?pool=&chain=` | Liquidity in a trading pool, by address or name | DefiLlama, GeckoTerminal, DexScreener, the pool's own balances |
| `lending` | `/v1/yield?project=&symbol=&chain=` | Supply or staking APY for an asset on a project and chain | DefiLlama, then the protocols' own contracts or services |
| `power` | `/v1/price?node_or_zone=&interval_start=` | Day-ahead power price for one hour | CAISO, ERCOT, NYISO, ISO New England, MISO, SPP, SMARD.de and Nordic sources |
| `sensors` | `/v1/reading?sensor=&metric=` | Latest reading of a river gauge, tide station or ocean buoy | USGS, NOAA |
| `threats` | `/v1/url?url=` | Whether public threat lists flag a web address | Cloudflare DNS filter, OpenPhish |
| `threats` | `/v1/indicator?indicator=` | The same for an IP address, domain or file hash, a threat group or malware name, and whether a CVE is exploited | SANS ISC, Spamhaus, Feodo Tracker, blocklist.de, CISA data in CVE records, MITRE ATT&CK |
| `threats` | `/v1/hash?indicator=` | Whether a file hash is known malware | Team Cymru |
| `prices` | `/v1/price?symbol=` | A coin's price in US dollars, now | Chainlink price feeds, read on chain |
| `reserves` | `/v1/reserve?asset=` | The reserve reported on chain behind a token | Chainlink proof-of-reserve feeds, read on chain |
| `weather` | `/v1/temperature?location=` | The temperature now in a town or at a point | Open-Meteo, and airport weather reports from the US National Weather Service |
| `forecast` | `/v1/forecast?location=&window_hours=` | High, low, rain, conditions and wind, up to 16 days ahead or for a past day since 2022 | Open-Meteo |
| `history` | `/v1/record?location=&date=` | What the weather was on a past day, back to 1940, and whether a stated forecast came true | Open-Meteo, NOAA daily summaries |
| `storms` | `/v1/storm?location=&window_hours=` | Storm risk from 0 to 1, strongest gust and total rain | Open-Meteo, US National Weather Service warnings |
| `supply` | `/v1/supply?token=` | A token's total supply in whole tokens | The token's contract, through PublicNode, dRPC and other public nodes. Solana's public node and Bitcoin explorers for those two |
| `stocks` | `/v1/share?ticker=` | The price of a US share | Chainlink price feeds, read on chain |
| `papers` | `/v1/papers?query=` | Research papers on a topic, with DOIs | Crossref, arXiv, OpenAlex, DataCite |
| `sanctions` | `/v1/screen?name=` | Whether a name, ship or wallet matches an entry on a sanctions list | US OFAC, UN, EU, UK and Canadian lists |
| `currency` | `/v1/fx?currency=` | Units of a currency for 1 US dollar, now | Coinbase, checked against the European Central Bank |
| `convert` | `/v1/convert?from_currency=&to_currency=&amount=` | An amount in one currency converted to another, now or on a past day | Coinbase, central bank rates through Frankfurter |
| `blocks` | `/v1/account?address=&block=&chain=&metric=` | An address's balance in Gwei and transaction count at a past block | Public archive nodes |
| `links` | `/v1/scan?url=` | Whether a link is safe to visit, from its address, its domain's age and threat lists | Cloudflare's malware-blocking DNS, OpenPhish, malware-filter, Spamhaus, Feodo Tracker, domain registries |
| `risk` | `/v1/risk?transaction=` | A risk level and score for a transaction hash or a payment described in words | Public nodes, OFAC's wallet list, the Chainalysis oracle, ScamSniffer, Sourcify, mempool.space, a language model |
| `uptime` | `/v1/uptime?target=` | Whether a website or server is up, with its status and response time, or an uptime percentage from figures given | The site itself, Cloudflare DNS, Globalping, companies' status pages |
| `health` | `/v1/health?api=` | Whether an API is healthy, degraded or down, with its status code and latency | The API itself, Cloudflare DNS, Globalping, companies' status pages |
| `addresses` | `/v1/locate?ip=` | Where an IP address is, and whose network it is on | IPinfo, ipapi.is, ipwho.is, country.is, [IP Geolocation by DB-IP](https://db-ip.com), MaxMind GeoLite |
| `filings` | `/v1/filings?entity=&period=` | Regulatory filings of a company, or on a topic, in a period | SEC EDGAR, US Federal Register, openFDA recalls |
| `holders` | `/v1/holders?token=&chain=` | How many addresses hold a token | Ethplorer, Binplorer, GeckoTerminal and Tronscan |
| `triage` | `/v1/triage?cve_id=` | How urgent a CVE is, with its score and whether it is used in attacks | NVD, the CVE Program, CISA and FIRST |
| `imagery` | `/v1/scene?location=` | What the newest clear satellite image shows at a place, and what changed | Copernicus Sentinel-2, Wikipedia, OpenStreetMap |
| `news` | `/v1/headlines?topic=` | Current headlines on a topic, most widely carried first | [The GDELT Project](https://www.gdeltproject.org/), Wikipedia current events, Hacker News, NASA |
| `profile` | `/v1/profile?company=` | A company's industry, headquarters, website and staff | Wikidata, and Wikipedia for staff counts and what the company does |
| `ledger` | `/v1/reconcile?invoice=&ledger=` | Whether an invoice matches the ledger, and by how much it is out | The records sent, read by a language model and added up in code |
| `orders` | `/v1/order?po_number=&vendor=` | Whether a purchase order is verified, with its status, amount and vendor | USAspending, a language model |
| `payments` | `/v1/payment?bin=` | Whether a card prefix, IBAN, SWIFT code or routing number is valid, and its network, bank and country | [BIN List Data](https://github.com/venelinkochev/bin-list-data) and [binlist-data](https://github.com/iannuttall/binlist-data) (CC BY 4.0, merged), openIBAN, GLEIF |
| `sla` | `/v1/sla?service=&period=` | Whether a service kept its uptime agreement, with uptime, allowed downtime and credits | vendors' status pages, [SLA.directory](https://sla.directory) (CC BY 4.0) |
| `air` | `/v1/air?location=` | The air quality index of a place now, on a past day or ahead, with its pollutants | Open-Meteo, from Copernicus CAMS |
| `transfers` | `/v1/transfer?transfer=` | Whether a crypto transfer happened as claimed, with its parties, token, amount and confirmations | public blockchain nodes, mempool.space, Blockstream, TronGrid |
| `state` | `/v1/state?reference=&chains=` | Whether a contract, wallet or token is in the same state on several chains | public blockchain nodes |
| `wash` | `/v1/wash?subject=` | Signs of wash trading in a token's market or in trades described in words | GeckoTerminal |
| `shipments` | `/v1/delay?shipment=` | How likely a shipment is to arrive late, and why | A language model, with rules behind it |
| `arrivals` | `/v1/window?carrier=&route=` | How long a parcel or freight shipment takes, and whether it kept its date | carriers' published service times, GeoNames (CC BY 4.0) for distances |
| `carriers` | `/v1/coverage?carrier=&area=` | Whether a carrier delivers to an address or postal code, and with which services | carriers' published service areas, GeoNames (CC BY 4.0) for places |
| `returns` | `/v1/returns?retailer=` | How long a shop takes returns, on what terms, and whether a purchase is still in time | published return policies |
| `driving` | `/v1/trip?origin=&destination=` | How long a trip takes by road, bike or on foot, and when to leave | OpenStreetMap, FOSSGIS route service |
| `fares` | `/v1/fare?fare=` | What an airline fare allows: changes, fees and refunds | airlines' published fare conditions |
| `games` | `/v1/game?game=` | The score and winner of a finished game, and who was at home | Polymarket public results, openfootball, engsoccerdata, international_results, nflverse, FiveThirtyEight, Retrosheet, Wikipedia |
| `outcomes` | `/v1/outcome?event=` | How a public event turned out: winner, or yes or no, and when it was settled | Polymarket public results, Wikidata, Wikipedia |
| `scores` | `/v1/score?game=` | The live score of a team or fixture, its last result and its next game | Polymarket public results, openfootball, engsoccerdata, international_results, nflverse, FiveThirtyEight, Retrosheet, Wikipedia |
| `financials` | `/v1/financials?asset=` | A company's reported figures and ratios, or a coin's market cap, volume and supply | SEC EDGAR, CoinLore, Chainlink, Kraken, Wikipedia |
| `tickets` | `/v1/ticket?ticket=` | How to resolve a support ticket | A language model, with a playbook behind it |
| `grade` | `/v1/grade?task=&output=` | A rating and score for a language model's answer | A language model |
| `grammar` | `/v1/proofread?text=` | A corrected text, with each correction | A language model |
| `search` | `/v1/search?query=` | An answer from the web to a question about now, with its pages | Wikipedia, the `news` miner, Hacker News, endoflife.date, the live figures of other miners here, a language model |
| `answers` | `/v1/answer?question=`, `/v1/chat?message=` | An answer to a question, with the facts behind it, or a reply to a message | Wikipedia, a language model |
| `documents` | `/v1/document?document=` | Whether a document looks authentic, with the evidence | A language model |
| `audit` | `/v1/audit?contract=` | The weaknesses in a smart contract, with fixes | Sourcify, pattern checks, a language model |
| `fraud` | `/v1/fraud?subject=` | Whether a message, offer or payment is fraud, with the scheme and its signs | Signs of about 20 schemes, Wikipedia |
| `bots` | `/v1/account?account=` | Whether an account is a bot or a person | GitHub, Mastodon, Wikipedia, Bluesky |
| `copies` | `/v1/compare?text=&source=` | Whether a text is copied from a source | Wikipedia, Wikisource |
| `moderation` | `/v1/moderate?text=` | Whether a post breaks common platform rules | Rules for eleven kinds of content |
| `keywords` | `/v1/keywords?text=` | The keywords of a text | A language model, with word statistics behind it |
| `research` | `/v1/research?question=` | A cited paragraph on a research question | OpenAlex, Europe PMC, Wikipedia, a language model |
| `facts` | `/v1/fact?claim=` | Whether a claim is true, with the fact that decides it | Wikipedia, OpenAlex, Europe PMC, a language model |
| `critique` | `/v1/code-review?code=` | A review of pasted code or of a public GitHub change | GitHub, a language model |
| `translate` | `/v1/translate?text=&target_language=` | A text in another language | A language model, MyMemory |
| `reader` | `/v1/extract?content=&fields=` | The values asked for, out of a text or a web page | The page itself, a language model, with patterns behind it |
| `sentiment` | `/v1/sentiment?text=` | The sentiment of a text, with a score and the reason | A language model, with word lists behind it |

Every answer has a short `answer` sentence with the value first. When a source is down, two sources disagree or a question is out of scope, the service says so. It does not guess. Every miner but `cve` and `domain` gives an out-of-scope reply as a 200 with `found: false` and the reason in `code`.

`changes`, `review` and `risk` use a language model, gpt-oss-120b on Workers AI, when a question holds text, logs or code that no public record settles. The reply names its source.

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

Cloudflare builds `cve` and `domain` on each push to `main`. The deploy workflow handles the rest. It runs the tests first, deploys one miner at a time, and goes back to the previous version when a miner stops answering. It needs two repository secrets: `CLOUDFLARE_API_TOKEN`, limited to Workers in one account, and `CLOUDFLARE_ACCOUNT_ID`.

To deploy one miner by hand and set the two optional keys:

```sh
npx wrangler deploy -c miners/vat/wrangler.jsonc
npx wrangler secret put NVD_API_KEY -c miners/cve/wrangler.jsonc
npx wrangler secret put GITHUB_TOKEN -c miners/changes/wrangler.jsonc
```

The NVD key is optional. Without it, NVD allows fewer calls. The GitHub token needs read access to public repositories and nothing else. GitHub allows 60 requests an hour without one and 5,000 with one. Each `registration.yaml` holds the deployed address. Run `npm run check -- --ready` before you register one.

The network reads each registration file from a public address. `npm run files -- --write` copies the current files to `registrations/public`, and the deploy workflow hosts them. The file name carries the file's hash, so a changed file gets a new address and a registered one stays as it was. Keep a file there for as long as its miner is registered.

The sanctions lists change often. `npm run lists` fetches them and cuts them into small files, and a daily workflow does that and deploys `sanctions` again. The miner refuses to answer from a copy more than a week old.

## Security

- Inputs are length-limited and checked before use. Unknown fields are ignored.
- Data comes from a fixed list of hosts, over HTTPS, with redirects refused and time and size limits.
- The certificate check resolves the host first and refuses private and reserved addresses.
- Each caller is limited to 120 requests a minute, and each miner to 300, per Cloudflare location. The limits are approximate.
- `changes` checks that a repository is public on every lookup, so it never describes a private one.
- Every miner but `cve` and `domain` logs its calls for a few days, for finding faults. Error messages never include internal details.
- Text sent to the language model is treated as material to judge. Its reply is checked against fixed values and stripped of markup.

## Limits

- `certificate` can't open a direct connection to hosts behind Cloudflare. For those it reads the public certificate logs and says so.
- `rates` gives no forecasts. Coverage outside the US is central bank rates, UK and Canadian mortgages, and euro area and World Bank series. Rates are published averages and not a lender's quote. For a past day, the prime and discount rates come from the Fed's weekly averages, so it can't answer for a week in which they changed.
- `changes` reads the results GitHub or GitLab recorded. When there are none, a language model judges the text in the question. It does not run any code itself.
- `review` reads a contract only when its source is verified on Sourcify. Its reading of code is a language model's opinion, not an audit. A clean result is not proof of safety. For a site, it reads the home page's headers and tests nothing else.
- `economy` gives yearly figures, usually a year or more behind, and monthly unemployment for 25 countries.
- `company` reads the national register in four countries. Elsewhere it covers companies that hold a Legal Entity Identifier. When it finds none, it says that this is no proof the company is unregistered. When a record has lapsed, it says so.
- `airports` shows airport-wide delays. For a flight it finds the usual route and checks both airports, but it can't see that flight's own delay.
- `chain` reads the chains listed in `miners/chain/chains.js`. It knows common tokens by symbol and any other by its contract address.
- `vat` depends on each country's register, and some are down at times. Germany and Spain don't share the holder's name.
- `pools` picks the deepest pool when several fit a name. It refuses when two different tokens share that name.
- `lending` finds pools of $400,000 or more in `lib/listed.js`, which `node scripts/listed.js` refreshes. It keeps reward tokens apart from the plain yield. On Bitcoin and Solana, `chain` reads the native coin only.
- `power` covers six US grid operators and 22 European bidding zones. PJM shares prices only with registered accounts, so it is left out. European prices are converted from euros at the European Central Bank's daily rate.
- `sensors` needs a station number. Readings are provisional.
- `prices` and `reserves` repeat what a feed reports, with the time it was written. A feed that has gone quiet is refused. `reserves` does not audit anything.
- `weather` gives Open-Meteo's current figure for the place, with the nearest airport reading beside it. The two can differ by a degree or two. If Open-Meteo is down, the airport reading stands in.
- `storms` scores the worst hazard in the forecast by fixed steps for gusts, rain, thunder and snow. Official warnings are added in the United States only. It does not replace a public warning.
- `history` reads a weather model's record for the place, which can differ from a station's reading by a degree or two. For a US station it reads NOAA's daily summary, which runs about a week behind. With no tolerance in the question, a forecast verifies within 2°C, with wet or dry judged at 1 mm.
- `supply` counts one chain at a time. It knows common tokens by symbol and any other by its contract address.
- `stocks` covers the 28 shares and funds that have a feed. While the exchange is closed it gives the last price, with its time.
- `papers` matches titles and abstracts. It does not read or judge the papers.
- `sanctions` compares names only. A match is not proof that it is the same person, and no match is not proof that anyone is clear. It allows for small spelling differences and says so. Wallets are checked against OFAC's published addresses. It needs Latin letters.
- `threats` reports what public lists say. An address on no list is not proven safe.

## Notices

This product uses the NVD API but is not endorsed or certified by the NVD.

Rates are repeated from the sources in the table and may be revised by them. None of them endorses this service or is liable for its use.

Economic figures are from the World Bank's World Development Indicators, under CC BY 4.0. Company records are from the GLEIF Global LEI Index. Norwegian VAT records are from the Brønnøysund Register Centre, under NLOD 2.0. Airport status is from the Federal Aviation Administration. London line status is powered by TfL Open Data. European power prices are from Bundesnetzagentur | SMARD.de and energy-charts.info, both under CC BY 4.0, Energi Data Service, Elpriset just nu and Hva koster strømmen. Yields and pool sizes are from DefiLlama. None of them endorses this service.

Town names are from GeoNames, under CC BY 4.0. Weather data is by [Open-Meteo.com](https://open-meteo.com/), under CC BY 4.0, and airport reports are from the US National Weather Service. Sanctions entries are from US Treasury OFAC, the UN Security Council, the European Commission and Global Affairs Canada. The UK Sanctions List contains public sector information licensed under the Open Government Licence v3.0. Thank you to arXiv for use of its open access interoperability.

© 2026 The MITRE Corporation. The ATT&CK names in this work are reproduced and distributed with the permission of The MITRE Corporation.

Coin figures: data provided by [CoinLore](https://www.coinlore.com/).

Football results before 2010 are from engsoccerdata, compiled by James Curley. NFL results are from nflverse and NBA results to 2015 from FiveThirtyEight, both under CC BY 4.0. Baseball: the information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at www.retrosheet.org.

Satellite figures contain modified Copernicus Sentinel data 2026. Place search and routes are © OpenStreetMap contributors, under the Open Database License. Text and staff counts from Wikipedia are under CC BY-SA 4.0.
