import { findMoney, sayMoney } from "../../lib/money.js";

const count = (text) => Number(text.replaceAll(",", ""));
const STOPS = [
  [/\b(?:was|is|been|has been|were)? ?cancell?ed\b/i, "cancelled", "the order was cancelled"],
  [/\brejected\b/i, "rejected", "the order was rejected"],
  [/\bexpired\b/i, "expired", "the order has expired"],
  [/\b(?:order|po)\b[^.]{0,30}\bclosed\b/i, "closed", "the order is closed"],
  [/\b(?:pending|awaiting|waiting for|needs?|without|no|not|hasn't been|isn't|never) (?:\w+ )?(?:approv\w*|sign-?off|authori[sz]\w*)\b/i, "pending approval", "it has no approval yet"],
  [/\b(?:no|missing|without a|lacks a|lacks) (?:second |required )?signature\b|\bunsigned\b/i, "pending approval", "a required signature is missing"],
  [/\b(?:exceeds|over|above) (?:the |his |her |their )?(?:\w+ )?(?:approval )?limit\b/i, "pending approval", "it is over an approval limit"],
  [/\bdifferent (?:bank )?(?:account|bank details)\b|\bnew bank (?:account|details)\b/i, "mismatch", "the bank account differs from the one on record"],
];

// Read an order against the invoice, receipt and approval given with it. Null when nothing in it can be checked.
export function byRules(text, vendor) {
  const parts = text.split(/(?<=[.;!?])\s+|,\s+(?=(?:(?:and|but|yet|then|today|the|an|they|we) )*(?:invoice|receipt|goods|sent))/);
  const about = (pattern) => parts.filter((part) => pattern.test(part));
  const invoiced = about(/\binvoiced?\b/i).flatMap((part) => findMoney(part.replace(/^[\s\S]*?(?=\binvoice)/i, "")))[0];
  const rest = parts.filter((part) => !/\binvoiced?\b|\b(?:policy|limit|threshold)\b/i.test(part)).join(" ");
  const [, ordered, unit] = rest.match(/(?<![\w-])(\d[\d,]*)\s+[\p{L}-]+(?:\s[\p{L}-]+){0,3}\s+(?:at|@|x)\s+[$€£₦]?\s?(\d[\d,]*(?:\.\d+)?)\s*(?:each|apiece|per)?/iu) ?? [];
  const money = findMoney(rest);
  const total = money.find(([amount]) => !unit || amount !== count(unit)) ?? null;
  const worked = unit ? count(ordered) * count(unit) : null;
  const amount = total?.[0] ?? worked;
  const currency = (total ?? money[0] ?? invoiced)?.[1] ?? null;
  const say = (value) => sayMoney(value, currency);
  const problems = [];
  let status = null;
  for (const [pattern, word, why] of STOPS) if (pattern.test(text)) { status ??= word; problems.push(why); }
  if (total && worked !== null && Math.abs(total[0] - worked) > 0.01) problems.push(`${ordered} at ${say(count(unit))} comes to ${say(worked)}, not ${say(total[0])}`);
  if (invoiced && amount !== null && Math.abs(invoiced[0] - amount) > 0.01) problems.push(`the invoice is ${say(invoiced[0])} and the order is ${say(amount)}`);
  const named = text.match(/\binvoice (?:names|is from|came from|from)\s+((?:[A-Z][\w&'-]*\s?){1,4})/)?.[1]?.trim();
  if (named && vendor && named.toLowerCase() !== vendor.toLowerCase()) problems.push(`the invoice names ${named}, not ${vendor}`);
  const wanted = count(ordered ?? text.match(/\bordered\s+(\d[\d,]*)/i)?.[1] ?? "0");
  const got = count(text.match(/\b(?:received|receipt(?:\s*(?:shows|:|of|for))?|delivered)\s*:?\s*(\d[\d,]*)\b/i)?.[1] ?? "0");
  if (wanted && got && got < wanted) { status ??= "partially received"; problems.push(`${got} of ${wanted} received so far`); }
  if (problems.length && !status) status = "mismatch";
  const backed = [/\bapproved\b/i.test(text) && "approved", got && got >= wanted && "received in full", invoiced && "matched by the invoice"].filter(Boolean);
  if (!problems.length && !backed.length) return null;
  const part = status === "partially received" && problems.length === 1;
  const why = problems.length ? `${problems.join("; ").replace(/^./, (letter) => letter.toUpperCase())}. ${part ? "Pay only for what has arrived, or wait for the rest." : "Hold the payment until the buyer settles this."}` : `The order is ${backed.join(", ")}, and its details agree with each other.`;
  return { verified: !problems.length || (part && backed.includes("approved")), status: status ?? (got ? "received" : "approved"), amount, currency, problems, why };
}
