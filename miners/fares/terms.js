import { lengths } from "../../lib/duration.js";

const CASH = "(?:(US\\$|A\\$|C\\$|S\\$|\\$|£|€|₦|₹|USD|EUR|GBP|NGN|INR|AUD|CAD|SGD|AED|ZAR|KES|\\bN(?=\\d{1,3},\\d{3}))\\s?(\\d[\\d,]*(?:\\.\\d+)?)|(\\d[\\d,]*(?:\\.\\d+)?)\\s?(USD|EUR|GBP|NGN|INR|AUD|CAD|SGD|AED|ZAR|KES|dollars|euros|pounds|naira|rupees))";
const cash = (match, at = 1) => ({ value: Number((match[at + 1] ?? match[at + 2]).replaceAll(",", "")), sign: match[at] ?? match[at + 3] });
const show = ({ value, sign }) => { const figure = value.toLocaleString("en-US", { maximumFractionDigits: 2 }); return /^[A-Za-z]{3,}$/.test(sign) ? `${figure} ${sign}` : `${sign}${figure}`; };
// The amount that stands closest to the words, before or after them.
const near = (text, words, after = 60) => {
  const next = text.match(new RegExp(`(?:${words})([^.;\\n]{0,${after}}?)${CASH}`, "i"));
  const back = text.match(new RegExp(`${CASH}([^.;,\\n]{0,30}?)(?:${words})`, "i"));
  if (next && back && back[5].length <= 4 && back[5].length < next[1].length) return cash(back);
  return next ? cash(next, 2) : back ? cash(back) : null;
};
const NUMBERS = { two: 2, three: 3, four: 4, five: 5, six: 6 };
const CHANGES = "changeable|change|changes|changing|rebook\\w*|reissue\\w*|modif\\w*|amend\\w*|reschedul\\w*";
const CANCELS = "cancel\\w*|refund\\w*";

// Fees by how long before departure: "more than 7 days before departure $50, within 7 days $150".
function tiers(text) {
  const rows = [];
  // "Up to 48 hours before ..., 25% after that": the second rule starts where the first ends.
  const then = text.match(/(\d{1,3})\s?%([^.;,]{0,40})\b(?:up to|until|more than|at least)\s+([^.;,]{2,24}?)(?: before[^.;,]*)?,\s*(?:and |or |but )?(?:(\d{1,3})\s?%([^.;,]{0,20})|(nothing|no refund)[^.;,]{0,20}?)\b(?:after(?: that)?|later|otherwise|within that)/i);
  if (then && lengths(then[3])[0]) {
    const edge = lengths(then[3])[0].seconds;
    const kind = /refund|back/i.test(then[2]) ? "refund" : /fee|charge|penalt/i.test(then[2]) ? "fee" : "refund";
    return [{ edge, over: true, share: Number(then[1]), said: `${then[1]}% ${kind} up to ${then[3]} before departure` }, { edge, over: false, share: then[4] ? Number(then[4]) : null, none: then[4] ? null : "none", said: then[4] ? `${then[4]}% ${kind} after that` : "no refund after that" }];
  }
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

// "Changes allowed up to 24 hours before departure", held against the hours that are left.
function deadline(text, asked) {
  const rule = text.match(/\b(chang\w*|cancel\w*|refund\w*)\b[^.;\n]{0,60}?\b(?:up to|until|at least|no later than|more than)\s+([^.;,\n]{2,24}?)\s+(?:before|prior)/i);
  const edge = rule && lengths(rule[2])[0];
  if (!edge || tiers(text)) return null;
  const own = lengths(text.replace(rule[0], " ")).filter(({ seconds }) => seconds !== edge.seconds).at(-1);
  if (!own || !/\b(?:can|allowed|possible|too late|still|may|will|is it|permitted)\b/i.test(asked)) return null;
  const late = own.seconds < edge.seconds;
  const what = /^chang/i.test(rule[1]) ? "change" : "cancel";
  const fee = near(text, what === "change" ? CHANGES : CANCELS);
  return { refundable: null, change_fee: what === "change" ? fee?.value ?? null : null, rules: [rule[0].trim()], answer: late ? `No, it's too late. The rules allow you to ${what} up to ${rule[2].trim()} before departure, and less than that is left.` : `Yes. The rules allow you to ${what} up to ${rule[2].trim()} before departure${fee ? `, for ${show(fee)}` : ""}.` };
}

// The rules written out in the request, applied to what is asked.
export function fromTerms(full, asked) {
  // "Minimum $90" bounds a fee and is not a price of its own.
  if (/no-?show[^.;\n]{0,40}(?:forfeit\w*|loses?|no refund|non-?refundable|no value)/i.test(full) && /(?:didn.?t|did not|never|not) (?:show|turn) up|missed (?:my|the) flight|no-?show/i.test(asked)) return { refundable: false, change_fee: null, rules: [], answer: "Nothing. The terms say a no-show forfeits the ticket, so no refund is due under the fare. Ask for the unused government taxes back, since many airlines return those." };
  const least = full.match(new RegExp(`\\b(?:min(?:imum)?(?: (?:fee|charge))?(?: of)?|at least|not less than)\\s+${CASH}`, "i"));
  const text = least ? full.replace(least[0], " ") : full;
  const cut = deadline(text, asked);
  if (cut) return cut;
  const body = asked && text.includes(asked) && text.length > asked.length + 20 ? text.replace(asked, " ") : text;
  const cancelBody = body.replace(/\bno[- ]?shows?\b[^.;\n]*/gi, " ");
  const shut = /\bnon-?refundable\b|\bno refunds?\b|\bnot refundable\b|\brefunds? (?:are |is )?not (?:permitted|allowed)|\bNONREF\b/i.test(cancelBody);
  const open = /\bfully refundable\b|(?<!non-?|not |non )\brefundable\b|\b(?:refunds?|cancell?ations?) (?:are |is )?(?:permitted|allowed)/i.test(body);
  const barred = /\bno changes?\b(?! fee)|\bchanges? (?:are |is )?not (?:permitted|allowed)|\bnon-?changeable\b|\bcan(?:'t|not) be changed\b/i.test(body);
  const freely = /\bfree changes?\b|\bno change fees?\b|\bchanges? (?:are |is )?free\b|\bchanges? (?:permitted |allowed )?(?:without|at no) (?:charge|fee|cost)/i.test(body);
  const changing = near(body, CHANGES);
  const cancelling = near(body, CANCELS);
  const shared = body.match(new RegExp(`(?:${CANCELS})[^.;\\n]{0,50}?(\\d{1,3})\\s?%|(\\d{1,3})\\s?%[^.;\\n]{0,40}?(?:${CANCELS})`, "i"));
  const percent = shared ? Number(shared[1] ?? shared[2]) : null;
  const facts = [shut, open, barred, freely, changing, cancelling, percent !== null].filter(Boolean).length;
  const rows = tiers(body);
  // "Before departure EUR 80, after departure EUR 150."
  const flown = /\bafter (?!departure (?:[A-Z]{3}|[$£€\d]))(?:departure|flying|i (?:fly|leave)|the (?:outbound|first))|\b(?:already|once) (?:flown|travel\w*|left)|\bpart(?:ly|ially)? (?:used|flown)|\b(?:from|while) (?:abroad|there)\b/i.test(text);
  const sides = ["before", "after"].map((side) => near(body, `${side} departure`, 25));
  if (sides[0] && sides[1] && sides[0].value !== sides[1].value) {
    const due = sides[flown ? 1 : 0];
    return { refundable: shut ? false : null, change_fee: new RegExp(CHANGES, "i").test(body) ? due.value : null, rules: [`before departure: ${show(sides[0])}`, `after departure: ${show(sides[1])}`], answer: `It costs ${show(due)}, the fee for ${flown ? "after" : "before"} departure, plus any difference in fare. The fee ${flown ? "before" : "after"} departure is ${show(sides[flown ? 0 : 1])}.` };
  }
  const paid = near(text, "paid|cost|price|worth|bought (?:it |the ticket )?for|ticket (?:is|was|of|for)|fare (?:is|was|of)", 25);
  const extra = near(text, "new (?:fare|flight|ticket)[^.?]{0,20}|fare difference|difference|more expensive|costs? more|higher|went up|goes up|rose(?: by)?", 30);
  // One stray fact beside an airline's name is a claim to check, and not a set of terms.
  if (!rows && ((facts < 2 && !(changing && extra) && !(paid && (percent !== null || cancelling))) || !/\b(?:fare|ticket|rule|policy|terms|condition|penalt\w*|fee|says?|states?|ticket|allows?|permits?)\b/i.test(body))) return null;

  const wantsChange = new RegExp(CHANGES, "i").test(asked) && !new RegExp(CANCELS, "i").test(asked.slice(0, Math.max(0, asked.search(new RegExp(CHANGES, "i")))));
  const base = { refundable: shut ? false : open || percent !== null || (cancelling !== null && !shut) ? true : null, change_fee: barred ? null : freely ? 0 : changing?.value ?? null, rules: body.split(/[.;\n]/).map((part) => part.trim()).filter((part) => part.length > 8).slice(0, 6) };

  if (rows) {
    const own = lengths(text).filter(({ seconds }) => !rows.some(({ edge }) => edge === seconds));
    const ask = own.at(-1) ?? lengths(asked)[0];
    const row = ask ? inTier(rows, ask.seconds) : null;
    if (row) {
      const cost = row.none === "free" ? "nothing" : row.none === "none" ? "the whole fare" : row.money ? show(row.money) : `${row.share}% of the fare`;
      const sum = paid && row.share && !row.money ? { value: (paid.value * row.share) / 100, sign: paid.sign } : row.money;
      const back = /\brefund|\bback\b/i.test(asked) && paid && (sum || row.none);
      const refund = back ? (row.none === "none" ? 0 : row.none === "free" ? paid.value : /refund\w*[^.;]{0,12}%|%[^.;]{0,10}refund/i.test(row.said) ? sum.value : paid.value - sum.value) : null;
      return { ...base, change_fee: wantsChange && row.money ? row.money.value : base.change_fee, answer: `${refund !== null ? `You would get ${show({ value: refund, sign: paid.sign })} back. ` : ""}The rule that applies is "${row.said}", ${/refund/i.test(row.said) && row.share ? "so the rest is lost" : `so it costs ${cost}${sum && !row.money ? `, which is ${show(sum)}` : ""}`}.` };
    }
  }
  const yesNo = /^\W*(?:can|could|is|are|does|do|will|would|may|am|if)\b/i.test(asked);
  if (wantsChange) {
    if (barred) return { ...base, answer: `${yesNo ? "No. " : ""}The rules don't allow changes to this fare${shut ? " and it is non-refundable, so a different date means buying a new ticket" : ""}.` };
    if (freely) return { ...base, answer: `${yesNo ? "Yes. " : ""}The change itself is free${extra ? `, so you pay only the ${show(extra)} difference in fare` : ", and you pay only any difference in fare"}.` };
    if (changing) { const ways = /\b(?:both (?:directions|ways|flights|legs)|round[- ]trip|each way|per direction)\b/i.test(text) && /\b(?:per|each) (?:direction|way|flight|leg|sector)\b/i.test(body) && /\bboth\b|\bround[- ]trip\b/i.test(text) ? 2 : 1;
      const people = Number((NUMBERS[text.match(/\b(\d|two|three|four|five|six) (?:passengers|people|travell?ers|tickets|of us)\b/i)?.[1].toLowerCase()] ?? text.match(/\b(\d) (?:passengers|people|travell?ers|tickets|of us)\b/i)?.[1] ?? 1));
      if (ways * people > 1) { const unit = changing.value + (extra?.value ?? 0); return { ...base, answer: `${yesNo ? "Yes, for a fee. " : ""}The total is ${show({ value: unit * ways * people, sign: changing.sign })}: ${show(changing)}${extra ? ` plus ${show(extra)} difference in fare` : ""}${ways > 1 ? ", for 2 directions" : ""}${people > 1 ? `${ways > 1 ? " and" : ", for"} ${people} passengers` : ""}.` }; }
      const total = extra ? { value: changing.value + extra.value, sign: changing.sign } : null; return { ...base, answer: `${yesNo ? "Yes, for a fee. " : ""}${total ? `The change costs ${show(total)}: the ${show(changing)} change fee plus ${show(extra)} difference in fare.` : `Changing it costs ${show(changing)}, plus any difference in fare.`}${shut ? " The fare is non-refundable, so cancelling gives nothing back unless the airline cancels." : ""}` }; }
  }
  if (paid && (cancelling || percent !== null) && !shut) {
    const share = percent !== null ? (paid.value * percent) / 100 : cancelling.value;
    const floor = least ? cash(least).value : 0;
    const taken = Math.max(share, floor);
    if (/\b(?:pay|cost|charge\w*|fee)\b[^?]*\?/i.test(asked) && !/\bback\b|\brefund/i.test(asked) && !/refund\w*[^.;]{0,12}\d+\s?%/i.test(body)) return { ...base, answer: `Cancelling costs ${show({ value: taken, sign: paid.sign })}${percent !== null ? `: ${percent}% of ${show(paid)} is ${show({ value: share, sign: paid.sign })}${floor > share ? `, which is under the ${show({ value: floor, sign: paid.sign })} minimum` : ""}` : ""}. You would get ${show({ value: paid.value - taken, sign: paid.sign })} back.` };
    const gives = percent !== null && /refund\w*[^.;]{0,12}\d+\s?%|\d+\s?%[^.;]{0,12}(?:refund|back)/i.test(body) && !/fee|penalt|charge|deduct|less|minus/i.test(body.match(/[^.;]*%[^.;]*/)?.[0] ?? "");
    const back = gives ? taken : Math.max(0, paid.value - taken);
    return { ...base, answer: `You would get ${show({ value: back, sign: paid.sign })} back: ${show(paid)}${gives ? ` at ${percent}%` : ` less ${percent !== null ? `${percent}%, which is ${show({ value: taken, sign: paid.sign })}` : `the ${show(cancelling)} cancellation fee`}`}.` };
  }
  const back = shut ? `non-refundable${cancelling ? `, though the rules name ${show(cancelling)} for cancelling` : ""}` : percent !== null ? `refundable less ${percent}%` : cancelling ? `refundable less ${show(cancelling)}` : open ? "refundable" : "silent on refunds";
  const moves = barred ? "changes aren't allowed" : freely ? "changes are free apart from any difference in fare" : changing ? `a change costs ${show(changing)} plus any difference in fare` : "it says nothing on changes";
  const lead = yesNo && /\brefund|\bmoney back\b|\bcancel/i.test(asked) ? (/\bnon-?refund/i.test(asked) ? (shut ? "Yes. " : "No. ") : shut ? "No. " : "Yes. ") : "";
  return { ...base, answer: `${lead}By these rules the fare is ${back}, and ${moves}. If the airline itself cancels, a refund is due whatever the fare.` };
}
