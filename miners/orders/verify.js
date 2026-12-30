import { badInput } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, askAbout, explained, phrases, tidy } from "../../lib/model.js";
import { findMoney, sayMoney } from "../../lib/money.js";
import { orderAdvice } from "./advice.js";
import { findAward, sameVendor } from "./awards.js";
import { byRules } from "./rules.js";

const RULES = `You verify a purchase order from the details in the request, as an accounts payable clerk would: against any order record, invoice, receipt, approval limit or policy that the request itself gives.
- "verified": true only when the details given support the order: number, vendor, amount, items and approval agree. False when any of them conflicts, the order is cancelled, closed, expired, not approved or over a limit, or the request gives nothing to check it against.
- "status": one or two words in lower case: approved, open, received, partially received, closed, cancelled, pending approval, rejected, mismatch, or not found. Use the status that the request states when it states one that nothing contradicts.
- "amount": the order's own value as a number, or null. Work out quantity times price when only those are given.
- "currency": its code, or null. "vendor": the vendor on the order, or null. "po_number": the order number, or null.
- "problems": up to 5 short phrases, each naming one conflict with both figures or names. Empty when all agrees.
- "reason": one to three plain sentences with the deciding facts and what to do next.
Never invent a record, an amount or an approval.`;

const NUMBER = /\b(?:p\.?o\.?|purchase order|order)\s*(?:number|no\.?|num|id|#)?\s*[:#]?\s*([A-Z0-9][A-Z0-9/_-]*\d[A-Z0-9/_-]*)/i;
const FEDERAL = /\b(?=[A-Z0-9]{13,17}\b)(?=\w*\d\w*\d\w*\d)[A-Z0-9]*[A-Z][A-Z0-9]*\b/;
const usd = (amount) => sayMoney(amount, "USD");

function fromAward(award, { vendor, text, today }) {
  const claimed = findMoney(text).map(([amount]) => amount).filter((amount) => amount > 0);
  const same = sameVendor(vendor, award.vendor);
  const wrongAmount = claimed.length > 0 && !claimed.some((amount) => Math.abs(amount - award.amount) <= Math.max(1, award.amount * 0.005));
  const verified = same !== false && !wrongAmount;
  const status = award.end && award.end < today ? "completed" : "active";
  const facts = `USAspending lists ${award.number}, ${/^[aeiou]/.test(award.kind) ? "an" : "a"} ${award.kind || "contract"} from the ${award.agency} to ${award.vendor}, worth ${usd(award.amount)}, ${award.start} to ${award.end || "no end date"}.`;
  const wrong = [same === false && `the vendor on record is ${award.vendor}, not ${tidy(vendor, 80)}`, wrongAmount && `the value on record is ${usd(award.amount)}, not ${usd(claimed[0])}`].filter(Boolean);
  return {
    po_number: award.number, verified, status: verified ? status : "mismatch", amount: award.amount, currency: "USD", vendor: award.vendor, problems: wrong, source: "USAspending",
    answer: `${verified ? `Yes, purchase order ${award.number} is verified, and its status is ${status}` : `No, purchase order ${award.number} is real but does not match: ${wrong.join(", and ")}`}. ${facts}${award.about ? ` It is for: ${award.about}` : ""}`,
  };
}

const unknown = (number, vendor) => ({
  po_number: number ?? null, verified: false, status: "not found", amount: null, currency: null, vendor: vendor ? tidy(vendor, 120) : null, problems: ["no record to check it against"], source: "USAspending",
  answer: `Not verified. No public record shows purchase order ${number ?? "with that number"}${vendor ? ` for ${tidy(vendor, 80)}` : ""}, and the request gives nothing else to check it against. A private order can only be confirmed by the buyer that issued it, so ask for the order copy, its approval and the goods receipt before you pay.`,
});

export async function verifyOrder({ po_number: given = "", vendor = "", question = "" }, ai, now = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10);
  const text = `${given} ${vendor} ${question}`;
  const sentence = given.trim().split(/\s+/).length > 4;
  const number = (sentence ? null : given.trim().replace(/^(?:po|p\.o\.|purchase order)\s*(?:number|no\.?|#)?\s*[:#]?\s+/i, "")) || text.match(FEDERAL)?.[0] || text.match(NUMBER)?.[1];
  if (!number && text.trim().split(/\s+/).length < 5) throw badInput("Send the purchase order number, and the vendor if you have it.");
  const awards = number ? await findAward(number, today).catch(() => null) : null;
  if (awards?.length) {
    const best = awards.find((award) => sameVendor(vendor || question, award.vendor)) ?? awards[0];
    const named = vendor || (question && !sameVendor(question, best.vendor) ? question.match(/\b(?:to|from|with|vendor|supplier)\s+((?:[A-Z][\w&.'-]*\s?){1,6})/)?.[1] : "") || "";
    return fromAward(best, { vendor: named, text: `${question}`, today });
  }
  const details = question.length > 0 ? question : given;
  const thin = details.replace(number ?? "", "").replace(vendor, "").match(/\d/) === null && !/\b(?:approved|cancell?ed|received|closed|invoice|receipt|limit|signed|pending|rejected|delivered)\b/i.test(details);
  if (thin && (number || vendor)) return unknown(number, vendor);
  const said = await askAbout(ai, RULES, [number && `PO number: ${number}`, vendor && `Vendor: ${vendor}`, `Request: ${details}`].filter(Boolean).join("\n"), ({ verified, status, amount, currency, vendor: seller, po_number: named, problems, reason }) => {
    const why = tidy(reason, 600);
    if (typeof verified !== "boolean" || !why || typeof status !== "string") return null;
    return { po_number: number ?? (tidy(named, 60) || null), verified, status: tidy(status, 40).toLowerCase(), amount: amount === null || !Number.isFinite(Number(amount)) ? null : Number(amount), currency: /^[A-Z]{3,4}$/.test(currency ?? "") ? currency : null, vendor: tidy(seller, 120) || vendor || null, problems: phrases(problems, 5), why, by: SMALL_NAME };
  }, { model: MODEL_SMALL }).catch(() => {
    const found = byRules(details, vendor);
    if (found) return { po_number: number ?? null, vendor: vendor || null, ...found, by: "rules" };
    if (/^\W*(?:how|why|what|which|when|should|explain)\b/i.test(details) || !/\d/.test(details)) return { general: orderAdvice(details), by: "rules" };
    return { po_number: number ?? null, vendor: vendor || null, verified: false, status: "not confirmed", amount: findMoney(details)[0]?.[0] ?? null, currency: findMoney(details)[0]?.[1] ?? null, problems: ["the details given don't settle it"], why: `The request doesn't show enough to pass it: I need the approved amount, what was received and what was invoiced. ${orderAdvice(details)}`, by: "rules" };
  });
  if (said.general) return explained(said);
  const { why, reply, by, ...rest } = said;
  const worth = rest.amount === null ? "" : `, for ${sayMoney(rest.amount, rest.currency)}`;
  return { ...rest, source: `the details in the request, read by ${by}`, answer: `${reply ? `${reply} ` : ""}${rest.verified ? "Yes, verified" : "No, not verified"}. Purchase order ${rest.po_number ?? "in the request"}${rest.vendor ? ` from ${rest.vendor}` : ""}${worth}: status ${rest.status}. ${why}` };
}
