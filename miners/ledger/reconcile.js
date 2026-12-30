import { badInput } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, askAbout, explained, phrases, tidy } from "../../lib/model.js";
import { advice } from "./advice.js";
import { reconcileThree, reconcileWorked, wayRound } from "./worked.js";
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
// A total listed beside the parts it is made of counts once. Several invoices are left as they are.
const once = (parts, text) => {
  if (parts.length < 3 || new Set([...text.matchAll(REF)].map(([, ref]) => ref.toUpperCase())).size > 1) return parts;
  const total = parts.find((part, i) => part > 0 && toCents(part) === toCents(addUp(parts.filter((_, j) => j !== i))));
  return total === undefined ? parts : [total];
};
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

// Records that carry references, as reference to total: "INV-20 Acme $1,500.00" to 20 and 1500.
function byReference(text) {
  const found = new Map();
  // "101 ($500), 102 ($750)".
  for (const [, key, sum] of text.matchAll(/(?<![\d$€£₦.,])(\d{2,8})\s*\((?:for )?([$€£₦]\s?[\d,]+(?:\.\d+)?)\)/g)) found.set(key, { name: `invoice ${key}`, total: findMoney(sum)[0][0], times: (found.get(key)?.times ?? 0) + 1, amount: findMoney(sum)[0][0] });
  if (found.size) return found;
  for (const line of text.split(/\n|;|(?<=\d),\s+(?=[A-Z])|(?<=\d)\.\s/)) {
    const refs = [...line.matchAll(REF)];
    const money = findMoney(line.replace(REF, " "));
    const [amount] = money.length === 1 ? money[0] : [...line.replace(REF, " ").matchAll(/(?<![\w/-])\d[\d,]*\.\d{2}\b/g)].slice(0, 1).map(([figure]) => toCents(figure) / 100);
    if (refs.length !== 1 || amount === undefined) continue;
    const key = refs[0][1].toUpperCase();
    const had = found.get(key);
    found.set(key, { name: refs[0][0].trim(), total: addUp([had?.total ?? 0, amount]), times: (had?.times ?? 0) + 1, amount });
  }
  return found;
}

// Each invoice against its own postings: what is short, over, posted twice, missing or not on any invoice.
export function pairs(invoice, ledger, currency) {
  const [billed, posted] = [byReference(invoice), byReference(ledger)];
  if (!billed.size || !posted.size || billed.size + posted.size < 3) return [];
  const say = (amount) => sayMoney(amount, currency);
  const digits = (value) => [...String(Math.abs(toCents(value)))].sort().join("");
  const out = [];
  for (const [key, { name, total }] of billed) {
    const paid = posted.get(key);
    if (!paid) out.push(`${name} for ${say(total)} has no ledger entry`);
    else if (paid.times > 1 && toCents(paid.amount) === toCents(total)) out.push(`${name} is posted ${paid.times} times`);
    else if (toCents(paid.total) !== toCents(total)) out.push(`${name} is ${say(total)} on the invoice and ${say(paid.total)} in the ledger${digits(paid.total) === digits(total) ? ", with two digits swapped" : ""}`);
  }
  for (const [key, { name, total }] of posted) if (!billed.has(key)) out.push(`${name} for ${say(total)} is only in the ledger`);
  return out;
}

// One text that tells it all: part payments, one payment for several invoices, a discount taken, or a double posting.
const MANY = { two: 2, three: 3, four: 4, five: 5, six: 6 };
export function told(given) {
  // "Two instalments of $450" is $450 twice.
  const text = given.replace(/\b(two|three|four|five|six|[2-6]) (?:equal )?(?:instal+ments|(?:part )?payments) of ([$€£₦]\s?[\d,]+(?:\.\d+)?)(?! and|,? \$)/gi, (_, count, amount) => `payments of ${Array(MANY[count.toLowerCase()] ?? Number(count)).fill(amount).join(" and ")}`);
  const money = findMoney(text);
  const currency = money[0]?.[1];
  const say = (amount) => sayMoney(amount, currency);
  const make = (invoice, ledger, explanation, issues = []) => report({ invoice, ledger, currency, issues, explanation, blocking: false, judgedBy: "rules" });
  if (!money.length || new Set(money.map(([, one]) => one)).size > 1) {
    const rate = Number(text.match(/\brate of (\d+(?:\.\d+)?)/i)?.[1]);
    if (!rate || money.length < 2) return null;
    const [[from, one], [to, other]] = money;
    const due = Math.round(from * rate * 100) / 100;
    return report({ invoice: due, ledger: to, currency: other, issues: [], explanation: `At ${rate}, ${sayMoney(from, one)} is ${sayMoney(due, other)}${toCents(due) === toCents(to) ? ", which is what the ledger holds" : ""}.`, blocking: false, judgedBy: "rules" });
  }
  if (/\b(?:twice|two times|duplicat\w+|double[- ](?:posted|paid|entry|booked))\b/i.test(text) && new Set(money.map(([amount]) => amount)).size === 1) {
    const [[amount]] = money;
    return make(amount, amount * 2, `The same ${say(amount)} is posted twice, so one of the two is a duplicate. Reverse the second entry.`, ["duplicate posting"]);
  }
  const [, debit, credit] = text.match(/\bdebits? of ([$€£₦]?\s?[\d,]+(?:\.\d+)?)\b[^.]{0,20}\bcredits? (?:note )?of ([$€£₦]?\s?[\d,]+(?:\.\d+)?)/i) ?? [];
  if (debit && money.length > 1) {
    const [due, less] = [toCents(debit.replace(/[^\d.]/g, "")) / 100, toCents(credit.replace(/[^\d.]/g, "")) / 100];
    return make(money[0][0], addUp([due, -less]), `The ledger's debit of ${say(due)} less its credit of ${say(less)} leaves ${say(addUp([due, -less]))}. Check what the credit is for, such as a credit note or a part payment.`, [`a credit of ${say(less)} in the ledger`]);
  }
  const fee = /\b(?:fee|charge|commission)\b/i.test(text) && money.length === 3 && toCents(money[0][0]) - toCents(money[1][0]) === toCents(money[2][0]);
  if (fee) return make(money[0][0], money[1][0], `The gap is the ${say(money[2][0])} fee that was taken on the way. Post it to bank charges and the invoice is settled in full.`, [`${say(money[2][0])} fee not posted`]);
  if (money.length === 1 && /\b(?:never|not|wasn't|missing|no|without)\b[^.]{0,30}\b(?:entered|posted|booked|recorded|entry|ledger)\b/i.test(text)) return make(money[0][0], 0, `The invoice for ${say(money[0][0])} has no ledger entry. Post it to the supplier's account and the matching expense.`, ["missing ledger entry"]);
  if (money.length === 1 && /\b(?:posted|booked|recorded|entered)\b[^.]{0,20}\b(?:in|on)\b/i.test(text)) return make(money[0][0], money[0][0], "The amount agrees. Only the period differs, which is a timing difference: post it in the month of the invoice if that period is still open, or accrue it.", ["posted in another period"]);
  const cut = text.match(/\b(?:less|minus|with|after|taking)\b[^.%]{0,20}?(\d+(?:\.\d+)?)\s?%[^.]{0,30}\bdiscount\b/i)?.[1];
  if (cut && money.length === 2) {
    const [[gross], [paid]] = money;
    const net = Math.round(toCents(gross) * (1 - cut / 100)) / 100;
    return make(net, paid, `${say(gross)} less ${cut}% is ${say(net)}${toCents(net) === toCents(paid) ? ", which is what was received. Post the discount to its own account" : ""}.`);
  }
  // "Settled by one payment of" and "two part payments:" part the invoices from the payments.
  const [head, ...rest] = text.replace(/^\W*(?:we|the customer|they) paid ([$€£₦]\s?[\d,.]+\d) (?:against|for|on) (?:an? |the )?(?:invoices? )?(?:of |for )?([$€£₦]\s?[\d,.]+\d)/i, "invoice $2, paid with $1").replace(/^[^.;]*\bledger\b([^;]*?)([$€£₦]\s?[\d,.]+\d)\s*[;,.]([^;]*\b(?:supplier|invoice|copy|statement)\b[^;]*?)([$€£₦]\s?[\d,.]+\d)[\s\S]*$/i, "invoice $4, paid with $2").split(/\b(?:were |was )?(?:settled|paid|cleared|covered) (?:by|with|in)\b|\b(?:two|three|four|part|partial|several)? ?(?:part |partial )?payments?(?: of|:| were| are| received)|\b(?:the )?(?:bank|statement|ledger|books?)\b[^.\d]{0,20}\b(?:shows?|has|have|records?|lists?|holds?)\b/i);
  const [due, paid] = [head, rest.join(" ")].map((part) => findMoney((part ?? "").split(/\b(?:how much|what is|do they|does it|is there)\b/i)[0]).map(([amount]) => amount));
  if (due.length && paid.length && (due.length === 1 || paid.length === 1) && !/%|\btax\b|\bvat\b/i.test(text)) {
    const [first, second] = [addUp(due), addUp(paid)];
    const left = Math.round((first - second) * 100) / 100;
    return make(first, second, left > 0 ? `${say(left)} is still outstanding: ${say(first)} due less ${paid.map(say).join(" and ")} paid.` : left < 0 ? `It was overpaid by ${say(-left)}.` : due.length > 1 ? `${due.map(say).join(", ")} add up to the payment.` : "The payments add up to the invoice.");
  }
  return null;
}

export function byRules(invoice, ledger) {
  const side = (given) => {
    const read = fromJson(given) ?? fromRate(given);
    if (read) return read;
    // A fee in brackets explains a gap and isn't a posting of its own.
    const text = given.replace(/\([^()]*\b(?:charge|fee)\b[^()]*\)/gi, " ").replace(/(?:[$€£₦]\s?[\d,]+(?:\.\d+)?\s*\+\s*)+[$€£₦]?\s?[\d,]+(?:\.\d+)?\s*=\s*/g, "");
    const [, before, credit] = text.match(/^([\s\S]*?),?\s*\bcredit note\b([\s\S]*)$/i) ?? [];
    if (credit && findMoney(before).length === 1 && findMoney(credit).length === 1) return { parts: [findMoney(before)[0][0], -findMoney(credit)[0][0]], currency: findMoney(before)[0][1] };
    const money = findMoney(text);
    // A posting that was reversed counts for nothing.
    if (/\brevers(?:ed|al)\b/i.test(text) && money.length === 2 && money[0][0] === Math.abs(money[1][0])) return { parts: [money[0][0], -money[0][0]], currency: money[0][1] };
    const refs = [...text.matchAll(REF)];
    const total = text.replace(/["{}[\]]/g, " ").replace(/\b\d+ (?=(?:invoices?|bills?|entries|lines|items|postings)\b)/gi, "").match(/\b(?:grand total|total due|amount due|net|total)\b[^\d\n]{0,25}(\d[\d,]*(?:\.\d+)?)/i)?.[1];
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
  const lines = other ? [] : pairs(invoice, ledger, billed.currency ?? posted.currency);
  if (lines.length) return report({ invoice: first, ledger: second, currency: billed.currency ?? posted.currency, issues: lines, explanation: `${lines.join("; ")}. Correct each of these entries.`, blocking: true, judgedBy: "rules" });
  // A gap of exactly the tax means that only the net was posted.
  const rate = Number(invoice.match(/(\d+(?:\.\d+)?)\s?%\s*(?:vat|gst|tax|sales tax)|(?:vat|gst|tax)[^\d%.]{0,10}(\d+(?:\.\d+)?)\s?%/i)?.slice(1).find(Boolean) ?? 0);
  if (rate && !other && second < first && Math.abs(toCents(second) * (1 + rate / 100) - toCents(first)) < 2) return report({ invoice: first, ledger: second, currency: billed.currency ?? posted.currency, issues: [`the ${rate}% tax is not in the ledger`], explanation: `The gap is exactly the ${rate}% tax: the ledger holds only the net amount. Post the tax to its own account.`, blocking: false, judgedBy: "rules" });
  return report({ invoice: first, ledger: second, currency: billed.currency ?? posted.currency, issues: other ? ["different currencies"] : [], explanation, blocking: other, judgedBy: "rules" });
}

// The gap carries a sign when the question says which side to take from which.
function signed(found, text) {
  const way = wayRound(text);
  return way && Number.isFinite(found?.difference) ? { ...found, discrepancy: way === "ledger" ? found.difference : -found.difference } : found;
}

export async function reconcile(given, ai) {
  return signed(await compare(given, ai), Object.values(given).join(" "));
}

const REASONS = /^\W*(?:how|why|what (?:is|are|does|do|usually|should|kind)|which|when|should|explain)\b/i;
const ORDERS = /\b(?:purchase order|p\.?o\.?|order(?:ed)?|goods receipt|received|receipt|grn|delivered)\b/i;

async function compare({ invoice, ledger = "", question = "" }, ai) {
  const whole = `${invoice}\n${ledger}\n${question}`;
  if (!/\d/.test(whole) && !/\b(?:how|why|what|which|when|should|explain)\b/i.test(whole)) throw badInput("Send the invoice and the ledger or payment records, with their amounts.");
  const counted = REASONS.test(question) ? null : reconcileWorked(invoice, ledger, question, report);
  if (counted) return counted;
  const currencyOf = (text) => findMoney(text)[0]?.[1] ?? text.match(/\b(USD|EUR|GBP|NGN|CHF|CAD|AUD|INR|KES|GHS|ZAR|SGD)\b/)?.[1];
  const all = question.includes(invoice) ? `${question} ${ledger}` : whole;
  const matched = !ledger && ORDERS.test(all) ? reconcileThree(all, currencyOf(all), report) : null;
  if (matched) return matched;
  const parts = [`Invoice: ${invoice}`, ledger && `Ledger: ${ledger}`, question && question !== invoice && `The whole request: ${question}`].filter(Boolean);
  const known = figuresIn(whole);
  const read = (said) => {
    const [billed, posted] = [once(numbers(said.invoice_parts), invoice), once(numbers(said.ledger_parts), ledger || invoice)];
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
    const plain = (found?.reconciled && !/\b(?:debit|credit)\b/i.test(whole)) || found?.issues.length || ledger ? found : told(whole.replace(/\n+/g, " ").trim()) ?? found;
    if (plain) return plain;
    const three = ORDERS.test(all) ? reconcileThree(all, currencyOf(all), report) : null;
    if (three) return three;
    // No model and no clear pair of figures: say what was read, and how to settle it.
    const [billed, posted] = [findMoney(invoice), findMoney(ledger)];
    const known = advice(whole);
    if (!billed.length && !posted.length) { if (known) return { judged_by: "rules", answer: known }; throw error; }
    const seen = [billed.length && `on the invoice side ${billed.slice(0, 6).map((one) => sayMoney(...one)).join(", ")}`, posted.length && `on the ledger side ${posted.slice(0, 6).map((one) => sayMoney(...one)).join(", ")}`].filter(Boolean).join(", and ");
    return { reconciled: null, discrepancy: null, issues: [], judged_by: "rules", answer: `I can't settle this from what was sent. I read ${seen}, with no matching figure on the other side. Send the posted or paid amount for the same invoice.${known ? ` ${known}` : ""}` };
  }
}
