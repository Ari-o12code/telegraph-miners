import { badInput } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, askAbout, explained, phrases, tidy } from "../../lib/model.js";
import { addUp, figuresIn, findMoney, sayMoney, toCents } from "../../lib/money.js";

const RULES = `You reconcile an invoice, or a set of invoices, with ledger, bank or payment records, as a careful accountant would.
Read out the figures only. The sums are done from your lists, so list every figure that counts once, signed.
- "invoice_parts": the amounts that make up what was invoiced: the stated total if one is given, or else each line (quantity times price, already multiplied), tax and shipping as positive numbers, and discounts and credit notes as negative numbers. With several invoices, one total for each.
- "ledger_parts": the amounts posted in the ledger or paid against those invoices, positive for payments or postings, negative for reversals and refunds. Leave out entries for other invoices or vendors. A duplicate posting counts, because it is in the ledger. Fees deducted by a bank count only when the ledger records them.
- "invoice_error": true when the invoice's own lines do not add up to its stated total.
- "issues": up to 6 short phrases, each naming one thing that does not match: a short or double payment, a wrong tax, a missing entry, another currency, vendor, invoice number or date. Empty when everything matches. A payment date after the invoice date is normal and is no issue.
- "blocking": true when an issue other than the amounts stops the match, such as another currency, vendor or invoice number, or a duplicate or missing entry.
- "currency": the invoice's currency code, or null.
- "explanation": one to three plain sentences on what differs and the most likely cause, and what to correct. If all matches, say what matches.
- "missing": "invoice" or "ledger" when that side has no figures at all, or null.
Never invent figures. Fields: exactly those above.`;

const numbers = (list) => (Array.isArray(list) ? list : []).map((value) => Number(typeof value === "string" ? value.replaceAll(/[^\d.-]/g, "") : value)).filter(Number.isFinite).slice(0, 200);
const REF = /\b(?:INV|INVOICE|BILL|REF)[-\s#]*(\d[\w-]*)\b/gi;

export function report({ invoice, ledger, currency, issues, explanation, reply, blocking, judgedBy }) {
  const gap = (toCents(ledger) - toCents(invoice)) / 100;
  const reconciled = gap === 0 && !blocking;
  const say = (amount) => sayMoney(amount, currency);
  const figures = `The invoice side is ${say(invoice)} and the ledger side is ${say(ledger)}`;
  const verdict = reconciled ? `Yes, it reconciles, with no discrepancy. Both sides come to ${say(invoice)}.` : gap === 0 ? `No, it does not reconcile. The amounts agree at ${say(invoice)}, but other details don't.` : `No, it does not reconcile. The discrepancy is ${say(Math.abs(gap))}: the ledger is ${gap < 0 ? "short" : "over"}. ${figures}.`;
  return { reconciled, discrepancy: Math.abs(gap), difference: gap, invoice_total: invoice, ledger_total: ledger, currency: currency ?? null, issues, explanation, judged_by: judgedBy, answer: `${reply ? `${reply} ` : ""}${verdict} ${explanation}`.trim() };
}

// Matching by rules, for plain amounts only: one total a side, or one amount for each posting.
const WORKED = /\b(?:each|per|at|hours?|qty|tax|vat|discount|credit note|charge|fee|refund|revers\w*)\b|%/i;

// Records sent as JSON: a stated total, or else the lines, or else what was posted.
function fromJson(text) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  const cents = (value) => toCents(typeof value === "number" || typeof value === "string" ? value : 0) || 0;
  const amount = (row) => {
    if (row?.total !== undefined) return cents(row.total);
    const lines = row?.lines ?? row?.items;
    if (Array.isArray(lines)) return lines.reduce((sum, line) => sum + Math.round((line.amount !== undefined ? cents(line.amount) : cents(line.price ?? line.unit_price) * Number(line.qty ?? line.quantity ?? 1))), 0) + cents(row.tax) + cents(row.shipping) - cents(row.discount);
    return cents(row?.debit ?? row?.amount ?? row?.paid ?? row?.value) - (row?.debit === undefined ? 0 : cents(row.credit));
  };
  const parts = (Array.isArray(data) ? data : [data]).map((row) => amount(row) / 100);
  return parts.some(Boolean) ? { parts, currency: (Array.isArray(data) ? data[0] : data)?.currency } : null;
}

// "14 hours at $150, sales tax 8%" as one worked total.
function fromRate(text) {
  const [, count, , rate] = text.match(/\b(\d[\d,.]*)\s+[\p{L}-]+(?:\s[\p{L}-]+)?\s+(at|@|x)\s+(?:[A-Z]{3}\s?)?[$€£₦]?\s?(\d[\d,]*(?:\.\d+)?)/iu) ?? [];
  if (!count || /\b(?:total|discount|shipping|credit note)\b/i.test(text)) return null;
  const tax = Number(text.match(/\b(?:tax|VAT|GST)\b[^\d%]{0,8}(\d+(?:\.\d+)?)\s?%|(\d+(?:\.\d+)?)\s?%\s*(?:sales )?(?:tax|VAT|GST)/i)?.slice(1).find(Boolean) ?? 0);
  return { parts: [Math.round(toCents(rate) * Number(count.replaceAll(",", "")) * (1 + tax / 100)) / 100], currency: findMoney(text)[0]?.[1] };
}

export function byRules(invoice, ledger) {
  const side = (given) => {
    const read = fromJson(given) ?? fromRate(given);
    if (read) return read;
    // A fee in brackets explains a gap and isn't a posting of its own.
    const text = given.replace(/\([^()]*\b(?:charge|fee)\b[^()]*\)/gi, " ");
    const [, before, credit] = text.match(/^([\s\S]*?),?\s*\bcredit note\b([\s\S]*)$/i) ?? [];
    if (credit && findMoney(before).length === 1 && findMoney(credit).length === 1) return { parts: [findMoney(before)[0][0], -findMoney(credit)[0][0]], currency: findMoney(before)[0][1] };
    const money = findMoney(text);
    const refs = [...text.matchAll(REF)];
    const total = text.replace(/["{}[\]]/g, " ").match(/\b(?:grand total|total due|amount due|net|total)\b[^\d\n]{0,25}(\d[\d,]*(?:\.\d+)?)/i)?.[1];
    if (new Set(refs.map(([, ref]) => ref)).size > 1) return { parts: money.map(([amount]) => amount), currency: money[0]?.[1] };
    if (!total && WORKED.test(text)) return { parts: [] };
    if (total) return { parts: [toCents(total) / 100], currency: money[0]?.[1] };
    const plain = money.length ? money.map(([amount]) => amount) : [...text.replace(REF, " ").matchAll(/(?<![\w/-])\d[\d,]*\.\d{2}\b/g)].map(([figure]) => toCents(figure) / 100);
    return { parts: plain, currency: money[0]?.[1] };
  };
  const [billed, posted] = [side(invoice), side(ledger)];
  if (!billed.parts.length || !posted.parts.length) return null;
  const [first, second] = [addUp(billed.parts), addUp(posted.parts)];
  const other = billed.currency && posted.currency && billed.currency !== posted.currency;
  const digits = (value) => [...String(Math.abs(toCents(value)))].sort().join("");
  const swapped = !other && first !== second && digits(first) === digits(second);
  const explanation = swapped ? "Both amounts have the same digits in another order, which points to a transposition: two digits swapped when the figure was typed. Correct the entry against the invoice." : other ? `The invoice is in ${billed.currency} and the ledger is in ${posted.currency}, so the two can't be matched without a rate.` : first === second ? "The amounts match." : second < first ? "Part of the invoice is unpaid or not posted. Look for a short payment, a missing entry or a deduction." : "More was posted than was invoiced. Look for a duplicate posting or an entry for another invoice.";
  return report({ invoice: first, ledger: second, currency: billed.currency ?? posted.currency, issues: other ? ["different currencies"] : [], explanation, blocking: other, judgedBy: "rules" });
}

export async function reconcile({ invoice, ledger = "", question = "" }, ai) {
  const whole = `${invoice}\n${ledger}\n${question}`;
  if (!/\d/.test(whole) && !/\b(?:how|why|what|which|when|should|explain)\b/i.test(whole)) throw badInput("Send the invoice and the ledger or payment records, with their amounts.");
  const parts = [`Invoice: ${invoice}`, ledger && `Ledger: ${ledger}`, question && question !== invoice && `The whole request: ${question}`].filter(Boolean);
  const known = figuresIn(whole);
  const read = (said) => {
    const [billed, posted] = [numbers(said.invoice_parts), numbers(said.ledger_parts)];
    const explanation = tidy(said.explanation, 700);
    if (!explanation || !billed.length || (!posted.length && said.missing !== "ledger" && !said.blocking)) return null;
    return { billed, posted, said, explanation, sure: [...billed, ...posted].filter((value) => known.has(Math.abs(toCents(value)))).length };
  };
  try {
    const found = await askAbout(ai, RULES, parts.join("\n\n"), read, { model: MODEL_SMALL, maxTokens: 2200 });
    if (found.general) return explained(found);
    const { billed, posted, said, explanation, reply } = found;
    const issues = phrases(said.issues);
    const currency = /^[A-Z]{3,4}$/.test(said.currency ?? "") ? said.currency : findMoney(whole)[0]?.[1];
    return report({ invoice: addUp(billed), ledger: addUp(posted), currency, issues, explanation, reply, blocking: Boolean(said.blocking && issues.length) || said.invoice_error === true, judgedBy: SMALL_NAME });
  } catch (error) {
    const split = ledger ? [invoice, ledger] : whole.split(/\b(?:ledger|bank (?:statement|record)|payments? (?:record|received)|general ledger|journal)\b/i);
    const found = split.length > 1 ? byRules(split[0], split.slice(1).join(" ")) : null;
    if (found) return found;
    throw error;
  }
}
