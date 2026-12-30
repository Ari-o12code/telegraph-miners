import { lengths } from "../../lib/duration.js";

const CASH = "(?:(US\\$|A\\$|C\\$|S\\$|\\$|£|€|₦|₹|USD|EUR|GBP|NGN|INR|AUD|CAD|SGD|AED|ZAR|KES|\\bN(?=\\d{1,3},\\d{3}))\\s?(\\d[\\d,]*(?:\\.\\d+)?)|(\\d[\\d,]*(?:\\.\\d+)?)\\s?(USD|EUR|GBP|NGN|INR|AUD|CAD|SGD|AED|ZAR|KES|dollars|euros|pounds|naira|rupees))";
const cash = (match, at = 1) => ({ value: Number((match[at + 1] ?? match[at + 2]).replaceAll(",", "")), sign: match[at] ?? match[at + 3] });
const show = ({ value, sign }) => { const figure = value.toLocaleString("en-US", { maximumFractionDigits: 2 }); return /^[A-Za-z]{3,}$/.test(sign) ? `${figure} ${sign}` : `${sign}${figure}`; };
const near = (text, words, after = 60) => { const match = text.match(new RegExp(`(?:${words})[^.;\\n]{0,${after}}?${CASH}`, "i")); if (match) return cash(match); const back = text.match(new RegExp(`${CASH}[^.;,\\n]{0,30}?(?:${words})`, "i")); return back ? cash(back) : null; };
const CHANGES = "change|changes|changing|rebook\\w*|reissue\\w*|modif\\w*|amend\\w*|reschedul\\w*";
const CANCELS = "cancel\\w*|refund\\w*";

// Fees by how long before departure: "more than 7 days before departure $50, within 7 days $150".
function tiers(text) {
  const rows = [];
  for (const part of text.split(/[.;\n]|,(?!\d)|\band\b/)) {
    const time = lengths(part)[0];
    const money = part.match(new RegExp(CASH, "i"));
    const share = part.match(/(\d{1,3})\s?%/);
    const none = /\bfree\b|\bno (?:fee|charge)\b|\bfull refund\b/i.test(part) ? "free" : /\bno refund\b|\bnon-?refundable\b|\bforfeit\w*\b|\bnothing\b/i.test(part) ? "none" : null;
    if (!time || !(money || share || none)) continue;
    const over = /\b(?:more than|over|at least|or more|earlier than|up to|until|before|prior|\d+\+)/i.test(part) && !/\b(?:within|less than|fewer than|under|inside)\b/i.test(part);
    rows.push({ edge: time.seconds, over, money: money ? cash(money) : null, share: share ? Number(share[1]) : null, none, said: part.trim() });
  }
  return rows.length >= 2 ? rows : null;
}
function inTier(rows, seconds) {
  const over = rows.filter((row) => row.over && seconds >= row.edge).sort((a, b) => b.edge - a.edge)[0];
  const under = rows.filter((row) => !row.over && seconds <= row.edge).sort((a, b) => a.edge - b.edge)[0];
  return over ?? under ?? null;
}

// The rules written out in the request, applied to what is asked.
export function fromTerms(text, asked) {
  const body = asked && text.includes(asked) && text.length > asked.length + 20 ? text.replace(asked, " ") : text;
  const shut = /\bnon-?refundable\b|\bno refunds?\b|\bnot refundable\b|\brefunds? (?:are |is )?not (?:permitted|allowed)|\bNONREF\b/i.test(body);
  const open = /\bfully refundable\b|(?<!non-?|not |non )\brefundable\b|\brefunds? (?:are |is )?(?:permitted|allowed)/i.test(body);
  const barred = /\bno changes?\b(?! fee)|\bchanges? (?:are |is )?not (?:permitted|allowed)|\bnon-?changeable\b|\bcan(?:'t|not) be changed\b/i.test(body);
  const freely = /\bfree changes?\b|\bno change fees?\b|\bchanges? (?:are |is )?free\b|\bchanges? (?:permitted |allowed )?(?:without|at no) (?:charge|fee|cost)/i.test(body);
  const changing = near(body, CHANGES);
  const cancelling = near(body, CANCELS);
  const share = body.match(new RegExp(`(?:${CANCELS})[^.;\\n]{0,50}?(\\d{1,3})\\s?%|(\\d{1,3})\\s?%[^.;\\n]{0,40}?(?:${CANCELS})`, "i"));
  const percent = share ? Number(share[1] ?? share[2]) : null;
  const facts = [shut, open, barred, freely, changing, cancelling, percent !== null].filter(Boolean).length;
  const rows = tiers(body);
  // One stray fact beside an airline's name is a claim to check, and not a set of terms.
  if (!rows && (facts < 2 || !/\b(?:fare|ticket|rule|policy|terms|condition|penalt\w*|fee|says?|states?|allows?|permits?)\b/i.test(body))) return null;

  const paid = near(text, "paid|cost|price|worth|bought (?:it |the ticket )?for|ticket (?:is|was|of|for)|fare (?:is|was|of)", 25);
  const extra = near(text, "new (?:fare|flight|ticket)[^.?]{0,20}|fare difference|difference|more expensive|costs? more|higher", 30);
  const wantsChange = new RegExp(CHANGES, "i").test(asked) && !new RegExp(CANCELS, "i").test(asked.slice(0, Math.max(0, asked.search(new RegExp(CHANGES, "i")))));
  const base = { refundable: shut ? false : open || percent !== null || (cancelling !== null && !shut) ? true : null, change_fee: barred ? null : freely ? 0 : changing?.value ?? null, rules: body.split(/[.;\n]/).map((part) => part.trim()).filter((part) => part.length > 8).slice(0, 6) };

  if (rows) {
    const ask = lengths(asked)[0] ?? lengths(text.slice(text.search(/\b(?:i|we|my|passenger)\b/i)))[0];
    const row = ask ? inTier(rows, ask.seconds) : null;
    if (row) {
      const cost = row.none === "free" ? "nothing" : row.none === "none" ? "the whole fare" : row.money ? show(row.money) : `${row.share}% of the fare`;
      const sum = paid && row.share && !row.money ? { value: (paid.value * row.share) / 100, sign: paid.sign } : row.money;
      const back = /\brefund|\bback\b/i.test(asked) && paid && (sum || row.none);
      const refund = back ? (row.none === "none" ? 0 : row.none === "free" ? paid.value : /refund\w*[^.;]{0,12}%|%[^.;]{0,10}refund/i.test(row.said) ? sum.value : paid.value - sum.value) : null;
      return { ...base, change_fee: wantsChange && row.money ? row.money.value : base.change_fee, answer: `${refund !== null ? `You would get ${show({ value: refund, sign: paid.sign })} back. ` : ""}The rule that applies is "${row.said}", so it costs ${cost}${sum && !row.money ? `, which is ${show(sum)}` : ""}.` };
    }
  }
  const yesNo = /^\W*(?:can|could|is|are|does|do|will|would|may|am|if)\b/i.test(asked);
  if (wantsChange) {
    if (barred) return { ...base, answer: `${yesNo ? "No. " : ""}The rules don't allow changes to this fare${shut ? " and it is non-refundable, so a different date means buying a new ticket" : ""}.` };
    if (freely) return { ...base, answer: `${yesNo ? "Yes. " : ""}The change itself is free${extra ? `, so you pay only the ${show(extra)} difference in fare` : ", and you pay only any difference in fare"}.` };
    if (changing) { const total = extra ? { value: changing.value + extra.value, sign: changing.sign } : null; return { ...base, answer: `${yesNo ? "Yes, for a fee. " : ""}${total ? `The change costs ${show(total)}: the ${show(changing)} change fee plus ${show(extra)} difference in fare.` : `Changing it costs ${show(changing)}, plus any difference in fare.`}${shut ? " The fare is non-refundable, so cancelling gives nothing back unless the airline cancels." : ""}` }; }
  }
  if (paid && (cancelling || percent !== null) && !shut) {
    const taken = percent !== null ? (paid.value * percent) / 100 : cancelling.value;
    const gives = percent !== null && /refund\w*[^.;]{0,12}\d+\s?%|\d+\s?%[^.;]{0,12}(?:refund|back)/i.test(body) && !/fee|penalt|charge|deduct|less|minus/i.test(body.match(/[^.;]*%[^.;]*/)?.[0] ?? "");
    const back = gives ? taken : Math.max(0, paid.value - taken);
    return { ...base, answer: `You would get ${show({ value: back, sign: paid.sign })} back: ${show(paid)}${gives ? ` at ${percent}%` : ` less ${percent !== null ? `${percent}%, which is ${show({ value: taken, sign: paid.sign })}` : `the ${show(cancelling)} cancellation fee`}`}.` };
  }
  const back = shut ? `non-refundable${cancelling ? `, though the rules name ${show(cancelling)} for cancelling` : ""}` : percent !== null ? `refundable less ${percent}%` : cancelling ? `refundable less ${show(cancelling)}` : open ? "refundable" : "silent on refunds";
  const moves = barred ? "changes aren't allowed" : freely ? "changes are free apart from any difference in fare" : changing ? `a change costs ${show(changing)} plus any difference in fare` : "it says nothing on changes";
  const lead = yesNo && /\brefund|\bmoney back\b|\bcancel/i.test(asked) ? (/\bnon-?refund/i.test(asked) ? (shut ? "Yes. " : "No. ") : shut ? "No. " : "Yes. ") : "";
  return { ...base, answer: `${lead}By these rules the fare is ${back}, and ${moves}. If the airline itself cancels, a refund is due whatever the fare.` };
}
