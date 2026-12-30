import { findDates } from "../../lib/dates.js";
import { findMoney, sayMoney } from "../../lib/money.js";

const count = (text) => Number(text.replaceAll(",", ""));
const LINE = /(?<![\w-])(\d[\d,]*)\s+[\p{L}-]+(?:\s[\p{L}-]+){0,3}\s+(?:at|@|x)\s+[$€£₦]?\s?(\d[\d,]*(?:\.\d+)?)\s*(?:each|apiece|per)?/iu;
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
  const parts = text.split(/(?<=[.;!?])\s+|,\s+(?=(?:(?:and|but|yet|then|today|the|an|they|we|[\w-]+'s) )*(?:invoice|receipt|goods|sent|approval|limit|spending|order amount))/);
  const about = (pattern) => parts.filter((part) => pattern.test(part));
  const lineOf = (part) => part.match(LINE)?.slice(1).map(count) ?? [];
  const billed = about(/\binvoiced?\b|\bbills?\b/i).map((part) => part.replace(/^[\s\S]*?(?=\binvoice|\bbill)/i, ""));
  const [many, each] = billed.map(lineOf).find(({ length }) => length) ?? [];
  const invoiced = many ? [many * each, billed.flatMap(findMoney)[0]?.[1] ?? null] : billed.flatMap(findMoney)[0];
  const rest = parts.filter((part) => !/\binvoiced?\b|\bbills\b|\b(?:policy|limit|threshold)\b/i.test(part)).join(" ");
  const [, ordered, unit] = rest.match(LINE) ?? [];
  const money = findMoney(rest);
  const total = money.find(([amount]) => !unit || amount !== count(unit)) ?? null;
  const worked = unit ? count(ordered) * count(unit) : null;
  // A tax between the lines and the total.
  const tax = Number(text.match(/\b(?:vat|tax|gst)\b[^.;\d]{0,12}(\d+(?:\.\d+)?)\s*%|(\d+(?:\.\d+)?)\s*%\s*(?:vat|tax|gst)\b/i)?.slice(1).find(Boolean) ?? 0);
  const net = Number(text.match(/\bsub-?total\b[^\d]{0,8}(\d[\d,]*(?:\.\d+)?)/i)?.[1].replaceAll(",", "") ?? NaN);
  const stated = Number(text.match(/(?<!sub-?)\b(?:grand )?total\b[^\d%]{0,12}(\d[\d,]*(?:\.\d+)?)(?!\s*%)/i)?.[1].replaceAll(",", "") ?? NaN);
  const base = Number.isFinite(net) ? net : worked;
  const summed = Number.isFinite(stated) && base ? base * (1 + tax / 100) : null;
  const amount = summed !== null && tax ? stated : total?.[0] ?? worked;
  const currency = (total ?? money[0] ?? invoiced)?.[1] ?? null;
  const say = (value) => sayMoney(value, currency);
  const problems = [];
  let status = null;
  for (const [pattern, word, why] of STOPS) if (pattern.test(text)) { status ??= word; problems.push(why); }
  if (Number.isFinite(net) && worked !== null && Math.abs(net - worked) > 0.01) problems.push(`${ordered} at ${say(count(unit))} comes to ${say(worked)}, not the subtotal of ${say(net)}`);
  if (summed !== null && Math.abs(stated - summed) > 0.02) problems.push(`${tax || Number.isFinite(net) ? `${say(base)}${tax ? ` plus ${tax}%` : ""}` : `${ordered} at ${say(count(unit))}`} comes to ${say(Number(summed.toFixed(2)))}, not ${say(stated)}`);
  const cap = Number(text.match(/\b(?:approval |spending |authority )?(?:limit|threshold)(?: of| is|:)?\s*[$€£₦]?\s?(\d[\d,]*(?:\.\d+)?)/i)?.[1].replaceAll(",", "") ?? NaN);
  const against = Math.max(amount && amount !== cap ? amount : 0, invoiced?.[0] ?? 0);
  if (cap && against > cap) { status ??= "pending approval"; problems.push(`${say(against)} is over the limit of ${say(cap)}`); }
  const ends = text.match(/\b(?:expires?|expiry|valid (?:until|to|through)|until)\b(?: date)?(?: on|:)?\s+([^.;]{4,30})/i);
  const [until] = ends ? findDates(ends[1]).dates : [];
  const [later] = until ? findDates(text.replace(ends[0], " ")).dates.filter((date) => date > until) : [];
  if (later) { status ??= "expired"; problems.push(`the order ran out on ${until}, before ${later}`); }
  if (summed === null && total && worked !== null && Math.abs(total[0] - worked) > 0.01) problems.push(`${ordered} at ${say(count(unit))} comes to ${say(worked)}, not ${say(total[0])}`);
  if (invoiced && amount !== null && Math.abs(invoiced[0] - amount) > 0.01) problems.push(`the invoice is ${say(invoiced[0])} and the order is ${say(amount)}`);
  const units = (pattern) => count(text.match(pattern)?.[1] ?? "0");
  const [sent, charged] = [units(/\bdelivery note[^.\d]{0,15}(\d[\d,]*)\s+\p{L}/iu), units(/\binvoice[^.\d$€£₦]{0,15}(\d[\d,]*)\s+\p{L}/iu)];
  if (sent && charged && charged !== sent) problems.push(`the invoice is for ${charged} and ${sent} were delivered`);
  const needs = text.match(/\b(?:needs?|requires?) (two|three|2|3) (?:signatures|approvals|approvers|sign-?offs)\b/i)?.[1]?.toLowerCase();
  const has = text.match(/\b(?:has|with|carries|shows|only) (?:only )?(no|one|two|1|2|a single) (?:signature|approval|approver|sign-?off)s?\b/i)?.[1]?.toLowerCase();
  const size = { no: 0, one: 1, "a single": 1, two: 2, three: 3 };
  if (needs && has && (size[has] ?? Number(has)) < (size[needs] ?? Number(needs))) { status ??= "pending approval"; problems.push(`it needs ${needs} approvals and has ${has}`); }
  // Two names for the vendor in one request: the order's and the invoice's.
  const seller = "((?:[A-Z][\\w&'-]*\\s?){1,5})";
  const [, listed] = text.match(new RegExp(`\\b(?:vendor|supplier)(?: is| named?|:)?\\s+${seller}`)) ?? [];
  const [, sender] = text.match(new RegExp(`\\binvoice\\b[^.]{0,30}\\b(?:from|by|names?)\\s+${seller}`)) ?? [];
  if (listed && sender && listed.trim().toLowerCase() !== sender.trim().toLowerCase()) problems.push(`the invoice comes from ${sender.trim()}, not ${listed.trim()}`);
  if (/\bdifferent address\b/i.test(text)) problems.push("the address differs from the one on the order");
  const named = text.match(/\binvoice (?:names|is from|came from|from)\s+((?:[A-Z][\w&'-]*\s?){1,4})/)?.[1]?.trim();
  if (named && vendor && named.toLowerCase() !== vendor.toLowerCase()) problems.push(`the invoice names ${named}, not ${vendor}`);
  const wanted = count(ordered ?? text.match(/\bordered\s+(\d[\d,]*)|(\d[\d,]*)\s+[\p{L}]+\s+ordered\b/iu)?.slice(1).find(Boolean) ?? "0");
  const arrived = [...text.matchAll(/(?<![\d,.$€£₦-])(\d[\d,]*)\s+(?:[\p{L}]+\s)?(?:were |was )?(?:received|delivered|arrived)\b/giu)].map(([, digits]) => count(digits));
  const got = arrived.length ? arrived.reduce((sum, one) => sum + one, 0) : count(text.match(/\b(?:received|receipt(?:\s*(?:shows|:|of|for))?|delivered)\s*:?\s*(\d[\d,]*)\b(?!\.\d)/i)?.[1] ?? "0");
  if (wanted && got && got < wanted) { status ??= "partially received"; problems.push(`${got} of ${wanted} received so far`); }
  if (problems.length && !status) status = "mismatch";
  const backed = [/\bapproved\b/i.test(text) && "approved", got && got >= wanted && "received in full", invoiced && "matched by the invoice", summed !== null && !problems.length && "right in its sums"].filter(Boolean);
  if (!problems.length && !backed.length) return null;
  const part = status === "partially received" && problems.length === 1;
  const why = problems.length ? `${problems.join("; ").replace(/^./, (letter) => letter.toUpperCase())}. ${part ? "Pay only for what has arrived, or wait for the rest." : "Hold the payment until the buyer settles this."}` : `The order is ${backed.join(", ")}, and its details agree with each other.`;
  return { verified: !problems.length || (part && backed.includes("approved")), status: status ?? (got ? "received" : "approved"), amount, currency, problems, why };
}
