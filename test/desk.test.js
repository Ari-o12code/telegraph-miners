import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, mock, test } from "node:test";
import { addUp, findMoney, sayMoney } from "../lib/money.js";
import { checkDocument } from "../miners/documents/check.js";
import { audit } from "../miners/audit/review.js";
import { review } from "../miners/critique/review.js";
import { proofread } from "../miners/grammar/proofread.js";
import { evaluate, ratingOf } from "../miners/grade/evaluate.js";
import { byRules as match, pairs, reconcile, told } from "../miners/ledger/reconcile.js";
import { sameVendor } from "../miners/orders/awards.js";
import { verifyOrder } from "../miners/orders/verify.js";
import { delayRisk } from "../miners/shipments/delay.js";
import { byRules as documentRules } from "../miners/documents/rules.js";
import { byRules as orderRules } from "../miners/orders/rules.js";
import { byRules as ticketRules, resolveTicket } from "../miners/tickets/resolve.js";
import { split } from "../miners/translate/memory.js";
import { translate } from "../miners/translate/translate.js";
import { json, mockFetch } from "./helpers.js";

const NOW = Date.parse("2026-12-29T12:00:00Z");
const says = (reply) => ({ run: mock.fn(async () => ({ response: JSON.stringify(reply) })) });
const out = { run: async () => { throw new Error("no allowance left"); } };
afterEach(() => mock.restoreAll());

test("adds money to the cent and reads it in words and signs", () => {
  assert.equal(addUp([0.1, 0.2, "1,200.40"]), 1200.7);
  assert.deepEqual(findMoney("$1,250.00, 300 euros, NGN 45,000 and US$2.5k"), [[1250, "USD"], [300, "EUR"], [45000, "NGN"], [2500, "USD"]]);
  assert.deepEqual(findMoney("INV-61 USD 1,000.00, then -45 EUR"), [[1000, "USD"], [-45, "EUR"]]);
  assert.deepEqual([sayMoney(1250, "USD"), sayMoney(-5.5, "CHF")], ["$1,250.00", "-5.50 CHF"]);
});

test("works out the discrepancy from the parts, whatever the model says it is", async () => {
  const said = { invoice_parts: [1000, 75], ledger_parts: ["1,000.00"], issues: ["tax was not paid"], blocking: false, currency: "USD", explanation: "The sales tax was left out." };
  const found = await reconcile({ invoice: "INV-7: goods $1,000, tax $75", ledger: "Paid $1,000.00" }, says(said));
  assert.deepEqual([found.reconciled, found.discrepancy, found.difference], [false, 75, -75]);
  assert.match(found.answer, /^No, it does not reconcile\. The discrepancy is \$75\.00: the ledger is short\. .* The sales tax was left out\.$/);
});

test("says yes when both sides agree, and no when another detail stops it", async () => {
  const same = { invoice_parts: [500], ledger_parts: [300, 200], issues: [], blocking: false, currency: "EUR", explanation: "Two payments cover it." };
  assert.match((await reconcile({ invoice: "EUR 500", ledger: "EUR 300 and EUR 200" }, says(same))).answer, /^Yes, it reconciles, with no discrepancy\. Both sides come to €500\.00/);
  const other = { ...same, issues: ["the payment is for another vendor"], blocking: true };
  const found = await reconcile({ invoice: "EUR 500", ledger: "EUR 500 to someone else" }, says(other));
  assert.deepEqual([found.reconciled, found.discrepancy], [false, 0]);
});

test("reconciles by rules when the model is out", async () => {
  const found = await reconcile({ invoice: "Invoice INV-1001, total due $1,250.00", ledger: "INV-1001 paid $1,200.00" }, out);
  assert.deepEqual([found.reconciled, found.discrepancy, found.judged_by], [false, 50, "rules"]);
  assert.equal(match("total EUR 90.00", "posted USD 90.00").reconciled, false);
});

test("knows one vendor under two spellings", () => {
  assert.deepEqual([sameVendor("Teel", "TEEL, INC."), sameVendor("Science Applications", "SCIENCE APPLICATIONS INTERNATIONAL CORPORATION"), sameVendor("Dell", "TEEL, INC."), sameVendor("", "TEEL")], [true, true, false, null]);
});

test("verifies a federal order against the public record", async () => {
  mockFetch({ "api.usaspending.gov": () => json({ results: [{ "Award ID": "70CMSD26P00000125", "Recipient Name": "TEEL, INC.", "Award Amount": 4865400, "Start Date": "2026-09-23", "End Date": "2027-02-08", "Awarding Agency": "Department of Homeland Security", Description: "WORKSTATIONS", "Contract Award Type": "PURCHASE ORDER" }] }) });
  const good = await verifyOrder({ po_number: "70CMSD26P00000125", vendor: "Teel Inc" }, out, NOW);
  assert.deepEqual([good.verified, good.status, good.amount, good.vendor], [true, "active", 4865400, "TEEL, INC."]);
  const bad = await verifyOrder({ po_number: "70CMSD26P00000125", vendor: "Dell", question: "Is PO 70CMSD26P00000125 to Dell for $90,000 real?" }, out, NOW);
  assert.match(bad.answer, /^No, purchase order 70CMSD26P00000125 is real but does not match: the vendor on record is TEEL, INC\., not Dell, and the value on record is \$4,865,400\.00, not \$90,000\.00/);
});

test("doesn't confirm a private order that nothing supports", async () => {
  mockFetch({ "api.usaspending.gov": () => json({ results: [] }) });
  const ai = says({});
  const found = await verifyOrder({ po_number: "PO-2026-0042", vendor: "Acme Supplies" }, ai, NOW);
  assert.deepEqual([found.verified, found.status, ai.run.mock.callCount()], [false, "not found", 0]);
});

test("checks a private order against the details given", async () => {
  mockFetch({ "api.usaspending.gov": () => json({ results: [] }) });
  const found = await verifyOrder({ po_number: "PO-778", vendor: "Acme", question: "PO-778 to Acme was approved for $5,000. The invoice says $5,600. Verify it." }, says({ verified: false, status: "mismatch", amount: 5000, currency: "USD", vendor: "Acme", problems: ["invoice $5,600 against order $5,000"], reason: "The invoice is $600 over the order." }), NOW);
  assert.match(found.answer, /^No, not verified\. Purchase order PO-778 from Acme, for \$5,000\.00: status mismatch\. The invoice is \$600 over/);
});

test("rates a shipment with the model, and by rules without it", async () => {
  const found = await delayRisk({ shipment: "Container held at customs in Lagos" }, says({ delay_probability: 0.72, factors: ["customs hold"], days: "3 to 6 days", reason: "It is held at customs.", action: "Send the missing papers." }));
  assert.deepEqual([found.risk_level, found.delay_probability], ["high", 0.72]);
  assert.match(found.answer, /^High risk of delay, with a probability of 0\.72\. Factors: customs hold\./);
  assert.equal((await delayRisk({ shipment: "Held at customs with missing documents during a port strike" }, out)).risk_level, "critical");
  assert.equal((await delayRisk({ shipment: "Parcel from Leeds to York, on schedule, clear weather" }, out)).risk_level, "low");
});

test("resolves a ticket, and has a playbook without the model", async () => {
  const found = await resolveTicket({ ticket: "I was charged twice" }, says({ resolved: true, resolution: "The second charge is a duplicate.", steps: ["Refund it."], escalate: null, category: "Billing", priority: "high", brief: "Refund the duplicate charge" }));
  assert.match(found.answer, /^Resolved\. The second charge is a duplicate\. Steps: 1\. Refund it\.$/);
  assert.equal((await resolveTicket({ ticket: "My account was hacked and I see charges" }, out)).category, "security");
  const mail = await resolveTicket({ ticket: "Refund me, I wrote from ada@example.org" }, says({ resolved: false, resolution: "Write to help@invented.example, from ada@example.org.", steps: ["Mail billing@invented.example."], escalate: "billing", category: "billing", priority: "high", brief: "Refund" }));
  assert.deepEqual([mail.answer.includes("invented.example"), mail.answer.includes("ada@example.org")], [false, true]);
});

test("grades an answer and refuses a score out of range", async () => {
  assert.deepEqual([10, 7.5, 5, 3, 0].map(ratingOf), ["excellent", "good", "fair", "poor", "failing"]);
  const found = await evaluate({ task: "Capital of Australia?", output: "Sydney" }, says({ score: 1, strengths: [], errors: ["the capital is Canberra, not Sydney"], reason: "The answer is wrong." }));
  assert.match(found.answer, /^Failing, 1 out of 10\. The answer is wrong\. Errors: the capital is Canberra, not Sydney\.$/);
  await assert.rejects(evaluate({ task: "Capital?", output: "x" }, says({ score: 40, reason: "Great" })), { status: 503 });
});

test("answers a general question, and puts the point asked about first", async () => {
  const general = says({ general: true, reply: "Three-way matching compares the order, the goods receipt and the invoice before payment." });
  assert.match((await verifyOrder({ po_number: "What is three-way matching, and why is it used?" }, general, NOW)).answer, /^Three-way matching compares/);
  assert.match((await reconcile({ invoice: "How does three-way matching work?" }, general)).answer, /^Three-way matching compares/);
  const point = says({ delay_probability: 0.4, factors: ["ice"], days: null, reason: "Ice slows the ferry.", action: "", general: false, reply: "Ice in the Baltic is the main reason." });
  assert.match((await delayRisk({ shipment: "Paper from Helsinki to Gdansk by ferry", question: "What is the main reason it could be late?" }, point)).answer, /^Ice in the Baltic is the main reason\. Medium risk of delay/);
});

test("reads dates, closures and urgent tickets by rules when the model is out", async () => {
  const late = await delayRisk({ shipment: "Osaka to Oakland, ETA 2027-02-09, promised by 2027-02-06" }, out);
  assert.deepEqual([late.risk_level, late.expected_delay], ["critical", "at least 3 days"]);
  assert.equal((await delayRisk({ shipment: "Truck to Calgary, snowstorm and the highway is closed" }, out)).risk_level, "high");
  assert.deepEqual(Object.values(ticketRules("The kettle you sent sparks when I plug it in")).slice(3, 6), ["the product safety team", "safety", "urgent"]);
  assert.equal(ticketRules("Someone changed my password and I can't get in").category, "security");
  assert.equal(ticketRules("How do I download last year's receipts?").category, "how to");
});

test("checks a private order by rules when the model is out", async () => {
  mockFetch({ "api.usaspending.gov": () => json({ results: [] }) });
  const of = async (question, vendor = "Birch Ltd") => { const found = await verifyOrder({ po_number: "PO-19", vendor, question }, out, NOW); return [found.verified, found.status, found.amount]; };
  assert.deepEqual(await of("PO-19 to Birch Ltd: 12 lamps at $30.00, approved on 3 Dec, total $360. Goods receipt shows 12 lamps. The invoice is $360."), [true, "received", 360]);
  assert.deepEqual(await of("PO-19 to Birch Ltd is for $700. The invoice is $760. Can we pay?"), [false, "mismatch", 700]);
  assert.deepEqual(await of("PO-19 to Birch Ltd for £410 was cancelled last week."), [false, "cancelled", 410]);
  assert.deepEqual(await of("PO-19, Birch Ltd: ordered 90 mugs, received 40 so far, value $270, approved."), [true, "partially received", 270]);
  assert.deepEqual((await of("PO-19 was approved for $900, and the invoice names Birch Trading with a different bank account."))[0], false);
});

test("works out rates, credit notes and JSON records by rules", () => {
  assert.equal(match("Design, 10 hours at $90, sales tax 5%", "Posted: $900.00").discrepancy, 45);
  assert.equal(match("INV-8 $610.00, credit note CN-2 for INV-8 $10.00", "INV-8 payment $600.00").reconciled, true);
  assert.equal(match("INV-9 NGN 80,000.00", "Transfer received NGN 79,950.00 (bank charge NGN 50 deducted)").discrepancy, 50);
  assert.equal(match('{"lines":[{"qty":2,"price":10.25},{"qty":1,"price":4.5}],"tax":1}', '[{"debit":26}]').reconciled, true);
});

test("orders: does the sums for tax, limits, expiry and part deliveries", () => {
  assert.equal(orderRules("Subtotal $2,000, VAT 7.5%, total $2,150. Approved.", "Kano Print").verified, true);
  assert.match(orderRules("Subtotal $2,000, VAT 7.5%, total $2,250. Approved.", "Kano Print").why, /comes to \$2,150/);
  assert.equal(orderRules("PO valid until 31 October 2026, invoice dated 3 November 2026 for $700, order amount $700.", "Sato").status, "expired");
  assert.equal(orderRules("The order total is $14,300, and the approver's limit is $10,000.", "Kite").status, "pending approval");
  assert.equal(orderRules("Order 12 pumps at $400. 8 pumps delivered on March 3 and 4 delivered on March 9.", "Hydra").status, "received");
});

test("documents: weekdays, date order, balances and line sums are checked", () => {
  const verdict = (text) => documentRules(text)?.verdict;
  for (const text of ["Permit dated Friday 3 June 2026, stamped.", "Licence issued 4 May 2024, expires 4 May 2023.", "Opening balance $200, deposits $50, withdrawals $20, closing balance $300.", "Bill: 2 lamps at $10 = $20, 1 desk at $90 = $90. Total $130."]) assert.equal(verdict(text), "suspicious", text);
  for (const text of ["Permit dated Wednesday 3 June 2026, stamped and signed.", "Lease signed on 4 May 2024, valid from 1 June 2024 until 31 May 2025, two witnesses.", "Bill dated 2 May 2026: 2 lamps at $10 = $20, 1 desk at $90 = $90. Total $110."]) assert.equal(verdict(text), "authentic", text);
});

test("ledger: pairs entries by reference, and reads a whole story in one text", () => {
  assert.deepEqual(pairs("INV-1 $10.00\nINV-2 $230.00\nINV-3 $5.00", "INV-1 paid $10.00\nINV-2 paid $320.00\nINV-4 paid $7.00", "USD"), ["INV-2 is $230.00 on the invoice and $320.00 in the ledger, with two digits swapped", "INV-3 for $5.00 has no ledger entry", "INV-4 for $7.00 is only in the ledger"]);
  assert.deepEqual([told("Two invoices of $40 and $60 were settled by one payment of $100.").reconciled, told("Invoice total $800. Two part payments: $300 and $200.").discrepancy, told("Bill for $90, paid in three instalments of $30.").reconciled], [true, 300, true]);
  assert.equal(told("Invoice 7 for $400, less 5% early payment discount. Bank shows $380 received.").reconciled, true);
  assert.equal(told("The $75 bill was posted twice.").discrepancy, 75);
  assert.match(match("$1,000 plus 10% VAT, total $1,100", "$1,000").explanation, /exactly the 10% tax/);
});

test("tickets and shipments: more kinds are told apart without the model", async () => {
  const kind = async (ticket) => (await resolveTicket({ ticket }, out)).category;
  assert.deepEqual(await Promise.all(["You charged me $5.99 after I cancelled in May.", "Please add a calendar view to the app.", "Where is my order? The tracking has not moved.", "The API is down for all our customers.", "The mug came broken."].map(kind)), ["billing", "feature request", "tracking", "outage", "wrong or damaged item"]);
  const risk = async (shipment) => (await delayRisk({ shipment }, out)).risk_level;
  assert.equal(await risk("ETA 3 May 2026, still at sea on 9 May 2026"), "critical");
  assert.equal(await risk("Parcel in transit, customs cleared, no exceptions"), "low");
  assert.equal(await risk("Held at Santos customs because the packing list is missing"), "high");
});

test("ledger: works out quantities, tax and retention without a model, and signs the gap as asked", async () => {
  const ask = (given) => reconcile(given, out);
  const taxed = await ask({ invoice: "INV-88 (Office chairs: qty 14 x $89.50, tax 7.25%)", ledger: "$1343.84", question: "Work out subtotal, tax, total and the gap (ledger minus invoice)." });
  assert.deepEqual([taxed.reconciled, taxed.discrepancy, taxed.invoice_total], [true, 0, 1343.84]);
  assert.equal((await ask({ invoice: "qty 6 x €410.00, tax 19%", ledger: "€2,460.00", question: "Gap, ledger minus invoice?" })).discrepancy, -467.4);
  const contract = "Contract C-12 is GBP 48,000.00 gross with 5% contractual retention (GBP 2,400.00).";
  assert.equal((await ask({ invoice: contract, ledger: "Paid 45,600.00 GBP. Retention payable GBP 2,400.00." })).reconciled, true);
  assert.match((await ask({ invoice: contract, ledger: "AP payment GBP 45,600.00" })).answer, /retention payable until it is released/);
  const three = await ask({ invoice: "Invoice: 40 units at $12.00. Purchase order: 40 units at $12.00. Goods receipt: 36 units." });
  assert.deepEqual([three.reconciled, three.discrepancy, three.issues], [false, 48, ["40 billed against 36 received"]]);
  assert.match((await ask({ invoice: "What is three-way matching?" })).answer, /purchase order and the goods receipt/);
  assert.equal((await ask({ invoice: "INV-5 total $300.00", ledger: "nothing yet" })).reconciled, null);
});

test("documents: compares fingerprints in code, and never leaves a thin question without an answer", async () => {
  const print = (text, kind = "sha256") => createHash(kind).update(text).digest("hex");
  const ask = (document, question) => checkDocument({ document, question }, out);
  const other = print("b").replace(/^./, (first) => (first === "0" ? "1" : "0"));
  const list = await ask(`Expected: ${print("a")} setup.exe; ${print("b")} notes.md. Computed: ${print("a")} setup.exe; ${other} notes.md;`, "Which files pass?");
  assert.equal(list.verdict, "forged");
  assert.match(list.answer, /^setup\.exe verifies, and notes\.md does not\./);
  assert.equal((await ask(`Published SHA-1: ${print("p", "sha1")}. Our copy: ${print("p", "sha1")}.`)).authentic, true);
  assert.equal((await ask(`Published MD5 ${print("p", "md5")}, ours ${print("q", "md5")}`)).authentic, false);
  assert.equal((await ask(`SHA-256 ${print("x", "sha1")} is on the notice`)).verdict, "suspicious");
  const thin = await ask("passport scan", "Genuine?");
  assert.deepEqual([thin.verdict, thin.authentic], ["inconclusive", null]);
  assert.match((await ask("Which security features tell a real banknote from a copy?")).answer, /watermark/);
});

test("orders: answers without a model even when the details don't settle it", async () => {
  assert.match((await verifyOrder({ po_number: "What does a blanket purchase order cover?" }, out)).answer, /limit and an end date/);
  assert.equal((await verifyOrder({ po_number: "PO-9", question: "PO-9 is for 30 lamps from Oru Light. Can it be paid?" }, out)).verified, false);
});

test("grammar, contract audit and code review answer questions without a model", async () => {
  const grammar = (text) => proofread({ text }, out).then(({ answer }) => answer);
  assert.match(await grammar("When is a semicolon right?"), /independent clauses/);
  assert.match(await grammar("Should I write who or whom here?"), /object/);
  const contract = await audit({ contract: "The withdraw function sends ether before updating the user's balance." }, out);
  assert.deepEqual([contract.risk_level, contract.safe], ["high", false]);
  assert.match(contract.answer, /^Reentrancy/);
  assert.equal((await audit({ contract: "Our club issues points for good attendance." }, out)).safe, null);
  const code = (given) => review({ code: given }, out);
  assert.equal((await code("The login query is built by concatenating user input into SQL.")).verdict, "request_changes");
  assert.match((await code("We run one query per order inside a loop. Any concern?")).answer, /one query/);
});

test("ledger: a model that lists a total beside its parts doesn't double it", async () => {
  const say = (invoice_parts, ledger_parts) => says({ invoice_parts, ledger_parts, issues: [], blocking: false, currency: "USD", explanation: "They agree.", missing: null, invoice_error: false });
  const net = await reconcile({ invoice: "INV-31 $1,900.00 less 3% early payment discount, net $1,843.00", ledger: "INV-31 paid $1,843.00" }, say([1900, -57, 1843], [1843]));
  assert.deepEqual([net.reconciled, net.invoice_total], [true, 1843]);
  const several = await reconcile({ invoice: "INV-1 $200, INV-2 $300, INV-3 $500", ledger: "INV-1 $200, INV-3 $500" }, say([200, 300, 500], [200, 500]));
  assert.equal(several.discrepancy, 300);
  const never = { run: async () => { throw new Error("not asked"); } };
  assert.equal((await reconcile({ invoice: "Invoice: 60 lamps at $21.00. Purchase order: 60 lamps at $20.00. Goods receipt: 60 lamps.", question: "What is wrong?" }, never)).discrepancy, 60);
});

test("ledger and documents read more shapes without a model", async () => {
  const ledger = (given) => reconcile(given, out);
  assert.equal((await ledger({ invoice: "Freight bill: 9 crates at $40.00, fuel surcharge $25.00", ledger: "$385.00" })).reconciled, true);
  assert.equal((await ledger({ invoice: "Batch total of 4 invoices: $9,540.00", ledger: "Control account: $9,450.00" })).discrepancy, 90);
  assert.equal((await ledger({ invoice: "Invoice INV-B2 $700 dated 3 Nov", ledger: "INV-B2 $700 paid 1 Dec, reversed 2 Dec -$700" })).ledger_total, 0);
  assert.deepEqual((await ledger({ invoice: "Invoice: 90 metres of hose at £3.00/m. PO: 90 m at £3.00. GRN: 80 m received." })).issues, ["90 billed against 80 received"]);
  const paper = async (document) => (await checkDocument({ document }, out)).verdict;
  assert.equal(await paper("Affidavit dated 9 June 2025, notary commission expired 1 February 2025."), "suspicious");
  assert.equal(await paper("Site plan from 1975 with GPS positions printed in the margin."), "suspicious");
  const md5 = (text) => createHash("md5").update(text).digest("hex");
  assert.equal(await paper(`List: a.tif ${md5("1")}, b.tif ${md5("2")}. Again: a.tif ${md5("1")}, b.tif ${md5("2")}`), "authentic");
});

test("every miner says what is missing when it is called with nothing", async () => {
  const limit = { limit: async () => ({ success: true }) };
  for (const name of readdirSync(new URL("../miners/", import.meta.url))) {
    // Some only load inside Cloudflare's runtime.
    const service = (await import(`../miners/${name}/index.js`).catch((error) => { if (error.code !== "ERR_UNSUPPORTED_ESM_URL_SCHEME") throw error; }))?.default;
    if (!service) continue;
    const [path] = readFileSync(new URL(`../miners/${name}/registration.yaml`, import.meta.url), "utf8").match(/(?<=- path: )\S+/);
    for (const query of ["", "?question="]) {
      const { status } = await service.fetch(new Request(`https://miner.test${path}${query}`), { CALLER_LIMIT: limit, TOTAL_LIMIT: limit });
      assert.ok(status === 400 || status === 200, `${name} ${query} ${status}`);
    }
  }
});

test("translate: a translation memory answers when the model is out", async () => {
  mockFetch({ "api.mymemory.translated.net": ({ search }) => json({ responseStatus: 200, responseData: { translatedText: `le magasin ouvre à midi (${new URLSearchParams(search).get("langpair")})`, detectedLanguage: "en" } }) });
  const said = await translate({ text: "Translate to French: The shop opens at noon." }, out);
  assert.match(said.translation, /^le magasin.*Autodetect\|fr/);
  assert.equal(said.target_language, "French");
  assert.equal(split("How do you say \"thank you\" in Japanese?").body, "thank you");
});
