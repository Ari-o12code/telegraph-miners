import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createService } from "../lib/service.js";
import { lookUpCompany } from "../miners/company/registry.js";
import changes from "../miners/changes/index.js";
import chain from "../miners/chain/index.js";
import { parseChain } from "../miners/chain/chains.js";
import { parseCurrency } from "../miners/currency/fx.js";
import { parseMonth, readIndicator } from "../miners/economy/indicator.js";
import lending from "../miners/lending/index.js";
import { parseHeight } from "../miners/mining/hashprice.js";
import { sbaLoan, studentLoan } from "../miners/rates/loans.js";
import { matchMore, quoteMore } from "../miners/rates/more.js";
import { quote } from "../miners/rates/rates.js";
import { rewrite } from "../miners/rates/rewrite.js";
import { exploited } from "../miners/threats/lists.js";
import { parseVat } from "../miners/vat/vies.js";
import { fromLogs, withDates } from "../miners/certificate/logs.js";
import { call, get, json, mockFetch, openLimits } from "./helpers.js";

afterEach(() => mock.restoreAll());
const NOW = Date.parse("2026-12-29T00:00:00Z");
const text = (body) => new Response(body);

test("reads inputs written as sentences", () => {
  for (const [input, code] of [["What is 1 USD in EUR right now?", "EUR"], ["EUR/USD", "EUR"], ["how many Swedish kronor for one US dollar", "SEK"], ["usd to cad exchange rate", "CAD"]]) assert.equal(parseCurrency(input), code, input);
  for (const input of ["EUR and GBP per USD", "how much is a dollar"]) assert.throws(() => parseCurrency(input), { status: 400 }, input);
  for (const input of ["hashprice at block 840,000", "What was it at height 840000 in sats?"]) assert.equal(parseHeight(input), 840000, input);
  for (const [input, code, number] of [["Is FR 27 552 032 534 a valid VAT number for Danone?", "FR", "27552032534"], ["VAT number: DE 811 569 869", "DE", "811569869"], ["6388047V", "IE", "6388047V"]]) assert.deepEqual(parseVat(input), { code, number }, input);
  for (const [input, name] of [["ethereum-mainnet", "Ethereum"], ["Base (chain id 8453)", "Base"], ["Arbitrum One mainnet", "Arbitrum One"]]) assert.equal(parseChain(input).name, name, input);
  for (const input of ["base sepolia testnet", "ethereum classic", "polygon zkevm"]) assert.throws(() => parseChain(input), { status: 422 }, input);
  assert.deepEqual([parseMonth("November 2026"), parseMonth("2026-11"), parseMonth("2026")], ["2026-11", "2026-11", null]);
});

test("reads Bitcoin and Solana", async () => {
  const id = "4a".repeat(32);
  mockFetch({
    "mempool.space": () => json({}, 503),
    "blockstream.info": (url) => json(url.pathname.includes("/address/") ? { chain_stats: { funded_txo_sum: 250000000, spent_txo_sum: 100000000 } } : { txid: id, status: { confirmed: true, block_height: 5 }, fee: 9, vout: [{ value: 100000000 }] }),
    "solana-rpc.publicnode.com": () => json({ result: { context: { slot: 7 }, value: 1500000000 } }),
  });
  const ask = async (path) => (await call(chain, get(path))).body;
  assert.deepEqual([(await ask("/v1/balance?chain=bitcoin&address=34xp4vRoCGJym3xR7yCVPFHoCNxv4Twseo")).balance, (await ask("/v1/balance?chain=Solana&address=9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM")).balance], [1.5, 1.5]);
  assert.deepEqual([(await ask(`/v1/transaction?chain=BTC&tx_hash=${id}`)).status, (await ask(`/v1/transaction?chain=BTC&tx_hash=${id}`)).block_number], ["confirmed", 5]);
  assert.equal((await ask("/v1/balance?chain=bitcoin&address=0x1234")).code, "bad_input");
});

test("a Bitcoin transaction is missing only when both explorers say so", async () => {
  mockFetch({ "mempool.space": () => json({}, 404), "blockstream.info": () => json({}, 404) });
  assert.equal((await call(chain, get(`/v1/transaction?chain=bitcoin&tx_hash=${"ab".repeat(32)}`))).body.status, "not_found");
  mock.restoreAll();
  mockFetch({ "mempool.space": () => json({}, 404), "blockstream.info": () => json({}, 429) });
  assert.equal((await call(chain, get(`/v1/transaction?chain=bitcoin&tx_hash=${"cd".repeat(32)}`))).status, 503);
});

test("reads staking yields from the projects themselves", async () => {
  mockFetch({ "eth-api.lido.fi": () => json({ data: { timeUnix: 1798460531, apr: 2.287 } }), "ethena.fi": () => json({ stakingYield: { lastUpdated: "23 Dec 26", value: 4.8 } }) });
  const ask = async (project, symbol) => (await call(lending, get(`/v1/yield?project=${project}&symbol=${symbol}&chain=Ethereum`))).body;
  assert.deepEqual([(await ask("lido", "stETH")).supply_apy, (await ask("ethena-usde", "sUSDe")).supply_apy], [231.33, 480]);
  assert.equal((await ask("lido", "USDC")).code, "not_covered");
});

test("reads monthly unemployment, and the yearly figure when there is none", async () => {
  mockFetch({ "fred.stlouisfed.org": (url) => (url.searchParams.get("id") === "UNRATE" ? text("observation_date,UNRATE\n2026-10-01,4.1\n2026-11-01,4.0\n") : json({}, 503)), "api.worldbank.org": () => json([{ lastupdated: "2026-10-01" }, [{ indicator: { id: "SL.UEM.TOTL.ZS" }, value: 3.4, date: "2025" }]]) });
  const direct = (key, load) => load();
  assert.deepEqual([(await readIndicator({ indicator: "unemployment rate", country: "US" }, direct, NOW)).month, (await readIndicator({ indicator: "unemployment rate", country: "DE" }, direct, NOW)).year], ["2026-11", 2025]);
});

test("stands in for a rate source that is down", async () => {
  mockFetch({ "data-api.ecb.europa.eu": () => json({}, 500), "api.db.nomics.world": () => json({ series: { docs: [{ period: ["2026-10", "2026-11"], value: [2.6, 2.7875] }] } }) });
  const got = await quoteMore({ title: "3-month Euribor", from: "ecb", id: "FM.M.U2.EUR.RT.MM.EURIBOR3MD_.HSTA" }, {}, NOW);
  assert.deepEqual([got.rate_pct, got.as_of, got.source], [2.7875, "2026-11", "European Central Bank, through DBnomics"]);
});

test("names the interbank rate as such when it stands in for a policy rate", async () => {
  mockFetch({ "stats.bis.org": () => json({}, 503), "fred.stlouisfed.org": () => text("observation_date,X\n2026-11-01,4.83\n") });
  const got = await quoteMore({ title: "The central bank policy rate in Australia", from: "bis", id: "AU" }, {}, NOW);
  assert.match(got.answer, /^4\.83%\. The overnight interbank rate, which follows the policy rate, in Australia/);
});

test("tells an exploited vulnerability from one that isn't", async () => {
  const record = (metrics) => json({ cveMetadata: { state: "PUBLISHED" }, containers: { adp: [{ metrics }] } });
  mockFetch({ "cveawg.mitre.org": (url) => (url.pathname.endsWith("1111") ? record([{ other: { type: "kev", content: { dateAdded: "2021-12-10" } } }]) : record([{ other: { type: "ssvc", content: { options: [{ Exploitation: "poc" }] } } }])) });
  assert.deepEqual([(await exploited("CVE-2021-1111")).used, (await exploited("CVE-2021-2222")).used], [true, false]);
});

test("reads the certificate logs only for a host behind Cloudflare", async () => {
  const good = { not_before: "2026-10-01T00:00:00Z", not_after: "2027-01-09T00:00:00Z", revoked: false, issuer: { friendly_name: "Let's Encrypt" } };
  const world = (found, headers = { "cf-ray": "1" }, status = 200) => {
    mock.restoreAll();
    mockFetch({ "a.test": () => new Response(null, { status, headers }), "api.certspotter.com": () => json(found) });
  };
  world([good]);
  assert.deepEqual([(await fromLogs("a.test", NOW)).certificate_valid, (await fromLogs("a.test", NOW)).valid_until], [true, "2027-01-09"]);
  assert.equal(await fromLogs("a.test", NOW + 400 * 86_400_000), null);
  for (const args of [[[{ ...good, revoked: true }]], [[]], [[good], {}], [[good], { "cf-ray": "1" }, 526]]) {
    world(...args);
    assert.equal(await fromLogs("a.test", NOW), null);
  }
});

test("notes the kind of a call and never its words", async () => {
  const lines = [];
  mock.method(console, "log", (line) => lines.push(line));
  const service = createService({ about: { service: "x", sources: [] }, tellsRefusals: true, kinds: { digits: /\d/ }, routes: { "/a": { reads: "x", params: { x: { required: true } }, handle: ({ x }) => ({ answer: x }) } } });
  const { body } = await call(service, get("/a?question=private%20words%2042"), { ...openLimits, NOTE_CALLS: "yes" });
  assert.equal(body.answer, "private words 42");
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines[0], /private|42/);
  assert.deepEqual(JSON.parse(lines[0]).kinds, ["digits"]);
});

test("reads loan questions without taking one place or product for another", async () => {
  assert.deepEqual(rewrite("mortgage APR 15 year").text, "mortgage rate 15-year");
  assert.deepEqual(rewrite("mortgage rate Apr 9, 2026").text, "mortgage rate Apr 9, 2026");
  assert.deepEqual([rewrite("30_year_fixed").text, rewrite("30Y fixed refinance rate").text], ["30-year fixed mortgage", "30-year fixed rate mortgage"]);
  assert.equal(rewrite("ECB main refinancing rate").text, "ECB main refinancing rate");
  assert.equal(rewrite("Wells Fargo 30-year mortgage").notes.length, 1);
  assert.deepEqual([matchMore("5-year fixed mortgage rate canada").id, matchMore("uk 2-year fixed mortgage").id], ["V80691335", "IUMBV34"]);
  const none = async () => ({});
  for (const text of ["5/1 ARM mortgage rate", "multifamily refinance in Mexico", "payday loan rate"]) await assert.rejects(quote(text, none, none, NOW), { status: 422 }, text);
});

test("gives federal student loan rates by school year", () => {
  assert.deepEqual([studentLoan("student loan rate", NOW).rate_pct, studentLoan("graduate student loan rate 2024-25", NOW).rate_pct, studentLoan("parent plus loan 2023", NOW).rate_pct], [6.52, 8.08, 8.05]);
  assert.throws(() => studentLoan("private student loan rate", NOW), { status: 422 });
});

test("adds the SBA limit to prime by loan size", () => {
  const prime = { rate_pct: 7.25, as_of: "2026-12-25", period: "business day", source: "Federal Reserve H.15", answer: "7.25%." };
  assert.deepEqual([sbaLoan("sba 7(a) loan rate", prime).rate_pct, sbaLoan("sba loan of $40,000", prime).rate_pct, sbaLoan("sba 7a loan $200k", prime).rate_pct], [10.25, 13.75, 13.25]);
});

test("doesn't call a company active when it is being wound up, and says when a record has lapsed", async () => {
  const record = (entity, registration) => json({ data: [{ attributes: { lei: "549300EXAMPLE0000012", entity: { legalName: { name: "GONE PLC" }, status: "ACTIVE", jurisdiction: "GB", legalAddress: { country: "GB" }, ...entity }, registration: { status: "ISSUED", ...registration } } }] });
  const ask = async (...args) => {
    mock.restoreAll();
    mockFetch({ "api.gleif.org": () => record(...args) });
    return lookUpCompany({ company: "Gone PLC", jurisdiction: "UK" });
  };
  const winding = await ask({ eventGroups: [{ events: [{ type: "LIQUIDATION", status: "IN_PROGRESS" }] }] }, {});
  assert.deepEqual([winding.active, /not active \(liquidation in progress\)/.test(winding.answer)], [false, true]);
  const lapsed = await ask({}, { status: "LAPSED", nextRenewalDate: "2020-11-13T00:00:00Z" });
  assert.deepEqual([lapsed.active, lapsed.confirmed, /^Listed as active, but not confirmed lately/.test(lapsed.answer)], [true, false, true]);
  assert.match((await ask({}, {})).answer, /^Yes\./);
});

test("says it can't tell when the language model is out, and doesn't fail", async () => {
  mock.method(console, "error", () => {});
  const env = { ...openLimits, AI: { run: async () => { throw new Error("daily allowance used"); } } };
  const change = "Since the last release the checkout page drops the discount code for people who are signed in";
  const { status, body } = await call(changes, get(`/v1/regression?change=${encodeURIComponent(change)}`), env);
  assert.deepEqual([status, body.verdict, body.regression_found], [200, "inconclusive", null]);
  assert.match(body.answer, /^Can't tell\. The language model/);
});

test("adds the dates and issuer from the logs to a trusted certificate", async () => {
  const good = { not_before: "2026-10-01T00:00:00Z", not_after: "2027-01-09T00:00:00Z", revoked: false, issuer: { friendly_name: "Let's Encrypt" } };
  const found = { host: "a.test", certificate_valid: true, reason: "trusted", answer: "Yes. a.test has a valid certificate." };
  mockFetch({ "api.certspotter.com": () => json([good]) });
  const more = await withDates(found, Date.parse("2026-12-30T00:00:00Z"));
  assert.deepEqual([more.certificate_valid, more.valid_until, more.issuer], [true, "2027-01-09", "Let's Encrypt"]);
  assert.match(more.answer, /^Yes\. .*valid until 2027-01-09, 10 days from now\.$/);
  const bad = { ...found, certificate_valid: false, reason: "not_trusted" };
  assert.equal(await withDates(bad), bad);
  mock.restoreAll();
  mockFetch({ "api.certspotter.com": () => new Response("", { status: 429 }) });
  assert.equal(await withDates(found), found);
});
