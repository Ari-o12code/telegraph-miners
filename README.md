# Telegraph miners

Small services that answer single, checkable questions for the Telegraph network. Each one runs as its own Cloudflare Worker and has its own registration file.

| Miner | Path | Answers | Sources |
| --- | --- | --- | --- |
| `cve` | `/v1/cvss?cve_id=` | CVSS v3 base score of a CVE | NVD, CVE Program |
| `domain` | `/v1/dns?name=&record_type=` | Whether a DNS record exists | Cloudflare DNS and Google Public DNS |
| `domain` | `/v1/email?domain=&record_type=` | Whether a mail lookup succeeds, with SPF and DMARC | The same two resolvers |
| `domain` | `/v1/certificate?host=` | Whether a TLS certificate is valid and trusted | A direct TLS connection |
| `rates` | `/v1/rate?rate=` | Latest published US interest rates | Federal Reserve H.15, New York Fed, Freddie Mac |

Every answer has a short `answer` sentence with the value first. When a source is down, two sources disagree or a question is out of scope, the service returns an error that says so. It does not guess.

## Run the tests

Needs Node 22 or later and `openssl`.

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
```

The NVD key is optional. Without it, NVD allows fewer calls. Put each deployed address in that miner's `registration.yaml`, then run `npm run check -- --ready`.

## Security

- Inputs are length-limited and checked before use. Unknown fields are ignored.
- Data comes from a fixed list of hosts, over HTTPS, with redirects refused and time and size limits.
- The certificate check resolves the host first and refuses private and reserved addresses.
- Each caller is limited to 120 requests a minute, and each miner to 300, per Cloudflare location. The limits are approximate.
- Requests are not logged or stored. Error messages never include internal details.

## Limits

- `domain` can't check certificates for hosts on Cloudflare's own network, because Workers can't open direct connections to it. It says it can't tell.
- `rates` gives the latest value only, not past dates or forecasts.

## Notices

This product uses the NVD API but is not endorsed or certified by the NVD.

Rates are repeated from the Federal Reserve Board, the Federal Reserve Bank of New York and Freddie Mac's Primary Mortgage Market Survey, and may be revised by them. None of them endorses this service or is liable for its use.
