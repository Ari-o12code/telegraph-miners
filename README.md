# Telegraph miners

Small services that answer single, checkable questions for the Telegraph network. Each one runs as its own Cloudflare Worker and has its own registration file.

| Miner | Path | Answers | Sources |
| --- | --- | --- | --- |
| `cve` | `/v1/cvss?cve_id=` | CVSS v3 base score of a CVE | NVD, CVE Program |
| `domain` | `/v1/dns?name=&record_type=` | Whether a DNS record exists | Cloudflare DNS and Google Public DNS |
| `domain` | `/v1/email?domain=&record_type=` | Whether a mail lookup succeeds, with SPF and DMARC | The same two resolvers |
| `domain` | `/v1/certificate?host=` | Whether a TLS certificate is valid and trusted | A direct TLS connection |
| `rates` | `/v1/rate?rate=` | Published US interest rates, today or on a past date | Federal Reserve, New York Fed, US Treasury, Freddie Mac |
| `changes` | `/v1/patch?patch=` | Whether a change passed its build and tests | GitHub, or results in the question |
| `changes` | `/v1/regression?change=` | Whether a change broke a check that passed before | GitHub, or results in the question |
| `review` | `/v1/review?target=` | Findings and a verdict for a package, code or site | OSV.dev, pattern checks, response headers |

Every answer has a short `answer` sentence with the value first. When a source is down, two sources disagree or a question is out of scope, the service returns an error that says so. It does not guess.

## Run the tests

Needs Node 22 or later.

```sh
npm ci
npm test
npm run check
```

`npm test` includes runs inside `workerd`, the Workers runtime. No test calls a live source.

## Deploy

```sh
npx wrangler deploy -c miners/cve/wrangler.jsonc
npx wrangler secret put NVD_API_KEY -c miners/cve/wrangler.jsonc
npx wrangler deploy -c miners/domain/wrangler.jsonc
npx wrangler deploy -c miners/rates/wrangler.jsonc
npx wrangler deploy -c miners/changes/wrangler.jsonc
npx wrangler secret put GITHUB_TOKEN -c miners/changes/wrangler.jsonc
npx wrangler deploy -c miners/review/wrangler.jsonc
```

The NVD key is optional. Without it, NVD allows fewer calls. The GitHub token needs read access to public repositories and nothing else. GitHub allows 60 requests an hour without one and 5,000 with one. Each `registration.yaml` holds the deployed address. Run `npm run check -- --ready` before you register one.

## Security

- Inputs are length-limited and checked before use. Unknown fields are ignored.
- Data comes from a fixed list of hosts, over HTTPS, with redirects refused and time and size limits.
- The certificate check resolves the host first and refuses private and reserved addresses.
- Each caller is limited to 120 requests a minute, and each miner to 300, per Cloudflare location. The limits are approximate.
- `changes` checks that a repository is public on every lookup, so it never describes a private one.
- Requests are not logged or stored. Error messages never include internal details.

## Limits

- `domain` can't check certificates for hosts on Cloudflare's own network, because Workers can't open direct connections to it. It says it can't tell.
- `rates` covers US rates only and gives no forecasts. It needs a full date for past values. For a past day, the prime and discount rates come from the Fed's weekly averages, so it can't answer for a week in which they changed.
- `changes` reads the results GitHub recorded. When GitHub has none, it reads exit codes and pass or fail counts written in the question. It does not run any code itself.
- `review` reads one package and version at a time, and does not read a contract from its address. It finds published advisories and common patterns. A clean result is not proof of safety. For a site, it reads the home page's headers and tests nothing else.

## Notices

This product uses the NVD API but is not endorsed or certified by the NVD.

Rates are repeated from the Federal Reserve Board, the Federal Reserve Bank of New York, the US Treasury and Freddie Mac's Primary Mortgage Market Survey, and may be revised by them. None of them endorses this service or is liable for its use.
