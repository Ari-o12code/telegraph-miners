import { advice } from "../ledger/advice.js";

// General purchase order questions, for when no model can answer them.
const TOPICS = [
  [/\bblanket\b|\bstanding order\b|\bcall-?off\b/i, "A blanket purchase order sets a price, a limit and an end date for repeated deliveries. Each release must fall before the end date and fit in what is left of the limit after earlier releases."],
  [/\bchange order\b|\bamend\w*|\brevis(?:ed|ion)\b/i, "A change to an approved order needs its own approval before the supplier acts on it. Check the invoice against the latest approved revision, and keep both versions on file."],
  [/\bsplit\w*\b[^.]{0,40}\b(?:orders?|purchases?)\b|\bapproval (?:limit|threshold)\b/i, "Splitting one purchase into several orders to stay under an approval limit breaks the control. Add up orders to the same supplier for the same need within a short period and send the total for approval at the right level."],
  [/\b(?:retroactive|after[- ]the[- ]fact|confirming)\b|\bwithout (?:a |an )?(?:purchase order|po)\b/i, "An order raised after the invoice gives no control over the spending. Hold the invoice, have the budget owner approve the exception with a reason, and record it."],
  [/\bfake\b|\bfraud\w*|\bgenuine\b|\bscam\b|\bspoof\w*/i, "Confirm an unexpected order by calling the buyer on a number you already have, never the one on the order. Warning signs are a look-alike mail domain, a new delivery address, rush shipping and a request for credit terms on a first order."],
  [/\bopen\b[^.]{0,20}\border|\bclos(?:e|ed|ing)\b/i, "Close an order once everything has been received and invoiced, or when the rest is cancelled in writing. An open order with nothing due lets a later invoice through by mistake."],
];
export const orderAdvice = (text) => TOPICS.find(([pattern]) => pattern.test(text))?.[1] ?? advice(text) ?? "A purchase order is verified when its number exists, the vendor, items, quantity, price and currency match, it was approved within the approver's limit, it is still open, and the goods were received. Any one of these that fails puts the payment on hold.";
