import { findMoney, sayMoney, toCents } from "../../lib/money.js";

// Invoices that give quantities, prices and rates: the sums are worked out in code, with every step shown.
const N = "(\\d[\\d,]*(?:\\.\\d+)?)";
const SIGN = "(?:(?:USD|EUR|GBP|NGN|CAD|AUD|CHF|INR|KES|GHS|ZAR|SGD|US\\$|C\\$|A\\$|[$€£₦¥₹])\\s?)?";
const LINES = [
  new RegExp(`\\b(?:qty|quantity)\\s*:?\\s*${N}\\s*(?:units?\\s*)?(?:x|×|\\*|@|at|,\\s*(?:unit )?price)\\s*:?\\s*${SIGN}${N}`, "gi"),
  new RegExp(`(?<![\\w.,$€£₦-])${N}\\s*(?:[\\p{L}-]+\\s*){0,4}(?:x|×|\\*|@|(?<![\\p{L}])at)\\s*${SIGN}${N}(?!\\s*%)`, "giu"),
];
const num = (text) => Number(String(text).replaceAll(",", ""));
const cents = (value) => Math.round((value + Number.EPSILON) * 100 + 1e-7);
const rate = (text, name) => { const found = text.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s?%\\s*(?:\\w+\\s+){0,2}?(?:${name})|\\b(?:${name})\\b(?:\\s+(?:of|at|rate))*\\s*:?\\s*\\(?(\\d+(?:\\.\\d+)?)\\s?%`, "i")); return found ? Number(found[1] ?? found[2]) : 0; };
const flat = (text, name) => { const found = text.match(new RegExp(`\\b(?:${name})\\b(?:\\s+(?:of|charge|cost|fee))*\\s*:?\\s*(${SIGN}${N})(?!\\s?%)`, "i")); return found ? cents(num(found[2])) : 0; };

export function worked(text) {
  const lines = [];
  for (const pattern of LINES) {
    for (const [, count, price] of text.matchAll(pattern)) lines.push([num(count), num(price)]);
    if (lines.length > 0) break;
  }
  const currency = findMoney(text)[0]?.[1];
  const say = (value) => sayMoney(value / 100, currency);
  const gross = lines.length > 0 ? lines.reduce((sum, [count, price]) => sum + cents(count * price), 0) : null;
  const retention = rate(text, "(?:contract(?:ual)? )?retention|retainage|holdback");
  if (gross === null && !retention) return null;
  const base = gross ?? toCents(findMoney(text)[0]?.[0] ?? 0);
  if (!(base > 0)) return null;
  const steps = gross === null ? [`Gross invoice ${say(base)}`] : [`${lines.length > 1 ? "Lines" : "Subtotal"} ${lines.slice(0, 6).map(([count, price]) => `${count.toLocaleString("en-US")} x ${sayMoney(price, currency)}`).join(" + ")} = ${say(base)}`];
  const off = rate(text, "(?:trade |volume |early payment |bulk )?discount");
  const less = off ? cents((base / 100) * (off / 100)) : flat(text, "discount");
  if (less) steps.push(`discount ${off ? `${off}% ` : ""}${say(less)}`);
  const tax = rate(text, "(?:sales )?tax|vat|gst|hst");
  const added = tax ? cents(((base - less) / 100) * (tax / 100)) : flat(text, "(?:sales )?tax|vat|gst|hst");
  if (added) steps.push(`tax ${tax ? `${tax}% ` : ""}${say(added)}`);
  const freight = flat(text, "shipping|freight(?: charge)?|delivery|handling|carriage|postage|(?:fuel |peak )?surcharge");
  if (freight) steps.push(`delivery ${say(freight)}`);
  const total = base - less + added + freight;
  const held = retention ? cents((total / 100) * (retention / 100)) : 0;
  const stated = text.match(new RegExp(`\\b(?:invoice total|grand total|total(?: due| amount)?|amount due)\\b\\s*(?:is|of|:)?\\s*${SIGN}${N}`, "i"))?.[1];
  return { subtotal: base / 100, tax: added / 100, total: total / 100, retention: held / 100, net: (total - held) / 100, stated: stated ? num(stated) : null, currency, steps };
}

// The amounts on the other side: what was posted or paid, read from its own field or from after "against the ledger".
export function postedIn(ledger, whole) {
  const own = findMoney(ledger);
  if (own.length > 0) return own;
  const [, after] = whole.match(/\b(?:against|versus|vs\.?|ledger(?: entry| shows| has| balance)?|posted|booked|paid|payment|bank)\b([\s\S]*)$/i) ?? [];
  return after ? findMoney(after.split(/\b(?:compute|calculate|what|is it|does|report|state)\b/i)[0]) : [];
}

// Which way round a question wants the gap: ledger minus invoice, or invoice minus ledger.
export const wayRound = (text) => (/\bledger\s*(?:minus|less|-|−)\s*(?:the )?invoice/i.test(text) ? "ledger" : /\binvoice\s*(?:minus|less|-|−)\s*(?:the )?ledger/i.test(text) ? "invoice" : null);

export function reconcileWorked(invoice, ledger, question, report) {
  const sum = worked(invoice);
  if (!sum) return null;
  const posted = postedIn(ledger, `${ledger} ${question}`.trim());
  if (posted.length === 0 || new Set(posted.map(([, one]) => one).concat(sum.currency ?? []).filter(Boolean)).size > 1) return null;
  if (/\b(?:revers\w*|refund\w*|duplicat\w*|twice|partial|part[- ]pay\w*|instal+ments?)\b/i.test(`${ledger} ${question}`)) return null;
  const paid = posted.reduce((all, [amount]) => all + toCents(amount), 0) / 100;
  const say = (value) => sayMoney(value, sum.currency ?? posted[0][1]);
  const steps = `${sum.steps[0]}${sum.steps.slice(1).map((step) => `, ${step}`).join("")}, invoice total ${say(sum.total)}.`;
  const same = (a, b) => toCents(a) === toCents(b);
  if (sum.retention > 0) {
    const about = `${steps} The retention is ${say(sum.retention)}, so ${say(sum.net)} is payable now.`;
    if (same(paid, sum.total)) return report({ invoice: sum.total, ledger: paid, currency: sum.currency, issues: [], explanation: `${about} The ledger's entries come to the full ${say(sum.total)}${posted.length > 1 ? `, as ${posted.map(([amount]) => say(amount)).join(" plus ")}` : ""}, so the retention is accounted for.`, judgedBy: "sums done in code" });
    if (same(paid, sum.net)) return report({ invoice: sum.net, ledger: paid, currency: sum.currency, issues: [`retention of ${say(sum.retention)} still held`], explanation: `${about} The ledger's ${say(paid)} is exactly that. Keep the ${say(sum.retention)} open as retention payable until it is released.`, judgedBy: "sums done in code" });
    return report({ invoice: sum.net, ledger: paid, currency: sum.currency, issues: ["the payment doesn't match the net of retention"], explanation: about, judgedBy: "sums done in code" });
  }
  const wrong = sum.stated !== null && !same(sum.stated, sum.total);
  const issues = [wrong && `the invoice states ${say(sum.stated)}, but its lines come to ${say(sum.total)}`, !same(paid, sum.total) && sum.tax > 0 && same(paid, sum.total - sum.tax) && "the tax is not in the ledger"].filter(Boolean);
  return report({ invoice: sum.total, ledger: paid, currency: sum.currency ?? posted[0][1], issues, explanation: `${steps} Ledger ${say(paid)}. Ledger minus invoice: ${toCents(paid) < toCents(sum.total) ? "-" : ""}${say(Math.abs(toCents(paid) - toCents(sum.total)) / 100)}.${issues.length > 0 ? ` ${issues[0][0].toUpperCase()}${issues[0].slice(1)}.` : ""}`, blocking: wrong, judgedBy: "sums done in code" });
}

// Invoice, order and goods receipt side by side, when each names a quantity, a price or a total.
const PARTS = [["invoice", /\b(?:invoice[ds]?|bill(?:ed)?)\b/i], ["order", /\b(?:purchase order|p\.?o\.?|order(?:ed)?)\b/i], ["receipt", /\b(?:goods receipts?|goods received(?: notes?)?|receipts?|received|grn|delivered|delivery note)\b/i], ["ledger", /\b(?:ledger|posted|booked|payments?|paid|bank)\b/i]];
export function threeWay(text) {
  const found = {};
  for (const piece of text.split(/;|\n|\.\s+(?=[A-Z])|,\s+(?=(?:and\s+)?(?:the\s+)?(?:purchase order|po\b|order(?:ed)?\b|goods|receipt|received|grn|invoice[ds]?\b|bill(?:ed)?\b|ledger|paid|delivered))/i)) {
    const first = PARTS.map(([name, pattern]) => [name, piece.search(pattern)]).filter(([, at]) => at >= 0).sort((a, b) => a[1] - b[1])[0]?.[0];
    if (!first) continue;
    const [, count, price] = [...piece.matchAll(LINES[0]), ...piece.matchAll(LINES[1])][0] ?? [];
    const units = count ? num(count) : num(piece.match(/(?<![\w$€£₦.,-])(\d[\d,]*)\s*(?:x\s+)?(?:units?|pcs|pieces|m|kg|litres?|liters?|tonnes?|hours?|cartons?|boxes|items?|bags?|chairs?|[a-z]{4,}s)\b/i)?.[1] ?? NaN);
    const total = findMoney(piece.match(/\btotal\b([\s\S]*)/i)?.[1] ?? "")[0]?.[0] ?? num(piece.match(new RegExp(`\\btotal\\b\\s*:?\\s*${SIGN}${N}`, "i"))?.[1] ?? NaN);
    const each = price ? num(price) : findMoney(piece.match(/\b(?:at|@|price)\b([\s\S]*)/i)?.[1] ?? "")[0]?.[0] ?? null;
    const had = (found[first] ??= { units: null, total: null, each: null });
    if (Number.isFinite(units)) had.units = (had.units ?? 0) + units;
    if (Number.isFinite(total)) had.total = total;
    if (each) had.each = each;
  }
  return found;
}

export function reconcileThree(text, currency, report) {
  const { invoice, order, receipt } = threeWay(text);
  if (!invoice || (!order && !receipt)) return null;
  const value = (part) => part?.total ?? (part?.units && part?.each ? cents(part.units * part.each) / 100 : null);
  const each = invoice.each ?? order?.each ?? (invoice.total && invoice.units ? invoice.total / invoice.units : null);
  const billed = value(invoice) ?? (invoice.units && each ? cents(invoice.units * each) / 100 : null);
  const issues = [];
  const say = (amount) => sayMoney(amount, currency);
  const units = [invoice.units, receipt?.units, order?.units];
  let due = billed;
  if (units[0] && units[1] && units[0] !== units[1]) {
    issues.push(`${units[0]} billed against ${units[1]} received`);
    if (each) due = cents(Math.min(units[0], units[1]) * (order?.each ?? each)) / 100;
  }
  if (units[0] && units[2] && units[0] !== units[2]) issues.push(`${units[0]} billed against ${units[2]} ordered`);
  if (invoice.each && order?.each && invoice.each !== order.each) { issues.push(`billed at ${say(invoice.each)} each against ${say(order.each)} on the order`); if (units[0]) due = cents(Math.min(units[0], units[1] ?? units[0]) * order.each) / 100; }
  if (due === billed && value(order) !== null && billed !== null && toCents(value(order)) !== toCents(billed) && !(units[0] && units[2])) { due = value(order); issues.push(`the invoice is ${say(billed)} and the order is ${say(due)}`); }
  if (due === billed && value(receipt) !== null && billed !== null && toCents(value(receipt)) !== toCents(billed) && !(units[0] && units[1])) { due = value(receipt); issues.push(`the invoice is ${say(billed)} and the goods received are worth ${say(due)}`); }
  if (billed === null || due === null || (!value(order) && !value(receipt) && !units[1] && !units[2])) return null;
  return report({ invoice: billed, ledger: due, currency, issues, explanation: issues.length > 0 ? `Line by line: ${issues.join("; ")}. Hold the difference until the supplier explains it or sends a credit note.` : "The invoice, the order and the goods received agree.", blocking: issues.length > 0, judgedBy: "sums done in code" });
}
