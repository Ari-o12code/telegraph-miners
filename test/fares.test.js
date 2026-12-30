import assert from "node:assert/strict";
import { test } from "node:test";
import { FARES } from "../miners/fares/airlines.js";
import { fareRule } from "../miners/fares/rules.js";

const ask = (fare, question = "") => fareRule({ fare, question });

test("fares: every airline and fare is complete and found by name", () => {
  for (const row of FARES) {
    assert.ok(row.said && row.refunding && /^(?:no|yes|fee|credit)$/.test(row.refund), `${row.airline} ${row.fare}`);
    assert.match(ask(row.airline).answer, new RegExp(row.airline.split(" ")[0]));
  }
});

test("fares: picks the fare that is named", () => {
  assert.equal(ask("Emirates Flex Plus").change_fee, 0);
  assert.equal(ask("United Basic Economy").refundable, false);
  assert.match(ask("", "Someone told me American Airlines Main Cabin tickets are non-refundable. Is that right?").answer, /^Yes\. American Airlines Main Cabin/);
  assert.match(ask("Lufthansa", "Which is more flexible, Lufthansa Economy Light or Qatar Economy Classic?").answer, /^Qatar Airways is more flexible/);
});

test("fares: applies terms written in the question", () => {
  assert.match(ask("x", "Fare rule: non-refundable. Changes permitted for USD 75 plus fare difference. The new flight costs $40 more. What will the change cost?").answer, /115 USD/);
  assert.match(ask("x", "Cancellation more than 7 days before departure $50, within 7 days $150. I cancel 3 days before. What do I pay?").answer, /costs \$150/);
  assert.match(ask("x", "Ticket terms: refunds permitted less 30%. I paid EUR 400. What comes back if I cancel?").answer, /280 EUR/);
});

test("fares: reads fare basis codes and the general rules", () => {
  assert.equal(ask("KLX14NR").refundable, false);
  assert.match(ask("x", "The airline cancelled my flight. My ticket is non-refundable. Can I get a refund?").answer, /^Yes\./);
  assert.match(ask("Zephyr Air Saver").answer, /no published rules/);
});

test("fares: works out tiers, both directions and the fares of one airline", () => {
  assert.match(ask("x", "Terms: 70% refund up to 72 hours before departure, 20% refund after that. I paid $500 and I cancel 10 hours before. Refund?").answer, /\$100 back/);
  assert.match(ask("x", "The ticket is changeable for a fee of $90 per direction. I must change both directions and the fare went up $10 each way. Total?").answer, /\$200/);
  assert.match(ask("Delta", "Which should I buy if I might cancel, Delta Main Basic or Main Classic?").answer, /^Main Classic/);
  assert.match(ask("x", "Rules: changes before departure USD 70, after departure USD 130. I want to change after flying out. Cost?").answer, /130 USD/);
});
