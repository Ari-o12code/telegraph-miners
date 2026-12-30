import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import payments from "../miners/payments/index.js";
import { checkPayment } from "../miners/payments/check.js";
import { checkIban, checkNuban, checkRouting, luhn, luhnDigit, networkOf } from "../miners/payments/numbers.js";
import { merge } from "../scripts/bins.js";
import { call, get, json, mockFetch, openLimits } from "./helpers.js";

afterEach(() => mock.restoreAll());
const rows = { 411: "411111|VISA|CREDIT|CLASSIC|JPMORGAN CHASE BANK, N.A.|US|CONOTOXIA SP. Z O.O\n", 539: "539983|MASTERCARD|DEBIT|STANDARD|GUARANTY TRUST BANK|NG|\n" };
const BINS = { fetch: async (request) => { const row = rows[new URL(request.url).pathname.slice(1, 4)]; return new Response(row ?? "", { status: row ? 200 : 404 }); } };

test("payments: check digits by each number's own rule", () => {
  assert.equal(luhn("4242424242424242"), true);
  assert.equal(luhn("4242424242424241"), false);
  assert.equal(luhnDigit("7992739871"), 3);
  assert.deepEqual([checkIban("GB29NWBK60161331926819").checksum, checkIban("GB28NWBK60161331926819").right], [true, "29"]);
  assert.deepEqual([checkRouting("021000021").checksum, checkRouting("021000022").right, checkRouting("121000248").district], [true, 1, "San Francisco"]);
  assert.deepEqual(["371449", "510510", "222100", "352800", "506105", "621234", "999999"].map((bin) => networkOf(bin)?.name), ["American Express", "Mastercard", "Mastercard", "JCB", "Verve", "UnionPay", undefined]);
  const right = checkNuban("0123456780", "058").right;
  assert.equal(checkNuban(`012345678${right}`, "058").valid, true);
});

test("payments: names the issuer and never repeats a full card number", async () => {
  const { status, body } = await call(payments, get("/v1/payment?bin=539983"), { ...openLimits, BINS });
  assert.equal(status, 200);
  assert.deepEqual([body.network, body.issuing_bank, body.issuing_country, body.valid, body.card_type], ["Mastercard", "Guaranty Trust Bank", "Nigeria", true, "debit"]);
  const whole = await checkPayment({ bin: "4111 1111 1111 1111", question: "Is 4111 1111 1111 1111 valid?" }, BINS);
  assert.equal(whole.valid, true);
  assert.ok(!JSON.stringify(whole).includes("4111111111111111"));
  assert.match((await checkPayment({ bin: "411111", question: "Is BIN 411111 a Mastercard?" }, BINS)).answer, /^No\. It is Visa, not Mastercard/);
});

test("payments: asks the bank list without the account number", async () => {
  const calls = mockFetch({ "openiban.com": () => json({ bankData: { name: "Commerzbank", bic: "COBADEFFXXX" } }) });
  const found = await checkPayment({ bin: "DE89 3704 0044 0532 0130 00" }, BINS);
  assert.equal(found.issuing_bank, "Commerzbank");
  assert.ok(!calls[0].href.includes("0532013000"));
  assert.match((await checkPayment({ bin: "DE88370400440532013000" }, BINS)).answer, /^No, .*should be 89/);
});

test("payments: two numbers in one question, and questions with none", async () => {
  mockFetch({});
  assert.match((await checkPayment({ bin: "539983", question: "Is BIN 539983 valid, and is routing number 121000248 valid?" }, BINS)).answer, /^Yes, 539983.*Yes, the US routing number 121000248.*Wells Fargo/);
  assert.match((await checkPayment({ bin: "How does the Luhn check work?" }, BINS)).answer, /ends in 0/);
  await assert.rejects(checkPayment({ bin: "hello there" }, BINS), { code: "bad_input" });
});

test("payments: merges the two issuer lists", () => {
  const { files } = merge("bin,brand,type,category,issuer,alpha_2\n411111,VISA,CREDIT,,\"CHASE BANK, N.A.\",US\n", "BIN,Brand,Type,Category,Issuer,IssuerPhone,IssuerUrl,isoCode2\n411111,VISA,CREDIT,CLASSIC,CONOTOXIA,,,PL\n539983,MASTERCARD,DEBIT,STANDARD,GTB,,,NG\n");
  assert.equal(files.get("411"), "411111|VISA|CREDIT|CLASSIC|CHASE BANK, N.A.|US|CONOTOXIA\n");
  assert.match(files.get("539"), /^539983\|MASTERCARD/);
});
