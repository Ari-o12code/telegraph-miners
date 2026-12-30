import { badInput } from "../../lib/errors.js";
import { FARES } from "./airlines.js";
import { fromCode } from "./basis.js";
import { fromTerms } from "./terms.js";

const say = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
const TOPICS = [
  [/\bhow (?:soon|quickly|fast|long)\b[^?]*\brefund\w*|\brefund\w*\b[^?]*\bhow (?:soon|quickly|fast|long)\b|\bwhen\b[^?]*\brefund\w*[^?]*\b(?:arrive|paid|processed)\b/i, "In the US an airline must pay a refund that is due within 7 business days for a credit card, and within 20 calendar days for cash, a debit card or another way of paying. In the EU and UK it is 7 days. A bank can take a few more days to show it.", null, null],
  [/(?<!\bafter )\b24[- ]hours?\b(?! before)[^?]*\b(?:cancel\w*|refund\w*|rule|free|change)\b|\b(?:cancel\w*|refund\w*|rule)\b[^?]*(?<!\bafter )(?<!\bafter the )\b24[- ]hours?\b(?! before)/i, "Yes. On flights to, from or within the US, an airline must let you hold a booking or cancel it for a full refund within 24 hours, when you booked directly with it at least 7 days before departure. It covers non-refundable and basic economy fares too. Elsewhere it is each airline's own choice, and many offer it.", true, null],
  [/\b(?:airline|carrier|they)\b (?:has |have |had )?(?:cancel\w*|delay\w*|reschedul\w*|moved?|shift\w*|chang\w* (?:my|the|our) (?:flight|schedule|time|departure))\b|\bschedule change\b|\bcancell?ed (?:my |the |by the )?(?:flight|airline)|\bflight (?:was|is|gets?|has been) (?:cancell?ed|delayed)/i, "Yes. When the airline cancels, a refund is due even on a non-refundable fare. In the US that also holds when a domestic flight moves by 3 hours or more, or an international one by 6, and you turn down the new flight. It must be paid within 7 business days to a credit card. In the EU and UK you choose between a refund within 7 days and another flight, and may be owed compensation of up to 600 euros.", true, null],
  [/\b(?:ill(?:ness)?|sick\w*|medical|death|died|bereave\w*|hospital\w*|visa (?:was |is )?(?:refus|den)\w*|jury|pregnan\w*)\b/i, "Yes, mostly. An airline doesn't have to refund a non-refundable ticket because the passenger is ill or can't travel. Many will waive a fee or give credit for a serious illness or a death in the family when they see proof, so ask with a doctor's letter or certificate. Travel insurance usually covers it, and unused government taxes can often be claimed back.", false, null],
  [/\bnon-?refundable\b[^?]*\b(?:tax\w*|mean\w*|any(?:thing)? back|credit|difference|vs|versus|or refundable)\b|\bwhat\b[^?]*\bnon-?refundable\b/i, "A non-refundable fare gives no cash back when you cancel by choice. Many still give a travel credit, sometimes less a fee, and unused government taxes can often be claimed. A refund is still due when the airline cancels, and within 24 hours of booking on US trips.", false, null],
  [/\bno[- ]?show\b|\b(?:don'?t|didn'?t|not|never) (?:turn|show) up\b|\bmiss(?:ed|ing)? (?:my|the|a|our|an) (?:\w+ )?(?:flight|leg|outbound)\b/i, "If you miss the flight without cancelling first, most fares lose all their value and the airline cancels the later flights on the same ticket. Flexible fares usually charge a no-show fee instead. Cancel or change before departure, even by minutes, to keep what the fare allows.", null, null],
  [/\bname (?:change|correction)|\bchange (?:the|my|a) (?:passenger )?name|\btransfer\w*\b[^?]*\b(?:ticket|someone|another)/i, "Mostly not. Airline tickets can't be passed to someone else on most full-service airlines, though spelling mistakes are corrected, often free within 24 hours. Low-cost airlines such as Ryanair, easyJet and Wizz Air sell a full name change for about 50 to 160 pounds or euros.", null, null],
  [/\badvance purchase\b|\bminimum stay\b|\bsaturday night\b|\bmaximum stay\b/i, "An advance purchase rule means that the fare must be bought a set number of days before departure, often 7, 14 or 21. A minimum stay, such as a Saturday night, and a maximum stay limit when you may fly back. Break one of these, such as by flying back before the Saturday, and the ticket is repriced at the next fare that fits, plus any change fee.", null, null],
  [/\b(?:combin\w*|mixed?|different fares|two fares|both fares|one ticket)\b[^?]*\b(?:rule\w*|fare\w*|restrict\w*|appl\w*)/i, "When one ticket mixes fares, the strictest rules usually apply to the whole ticket. A flexible outbound with a basic return is treated as basic for refunds, and often for changes too. Two separate tickets keep their own rules.", null, null],
  [/\bfare difference\b|\bdifference in fare\b|\bno change fee\b[^?]*\b(?:free|mean|pay)/i, "No change fee doesn't mean a free change. You still pay the difference when the new flight costs more. When it costs less, some airlines give the rest as credit and others keep it.", null, 0],
  [/\b(?:partly|partially|half|one leg|outbound|return leg|first leg)\b[^?]*\b(?:used|flown|unused|refund\w*)/i, "Once part of the ticket is used, a refund is worked out again: the airline takes the full price of the flown part from what you paid, and refunds what is left only if the fare allows it. On discounted fares that is often nothing but taxes.", null, null],
  [/\bbasic economy\b/i, "Basic economy is the cheapest fare and the strictest. Most US airlines allow no changes and give no refund after the first 24 hours, the seat is given at check-in, and you board last. Some let you cancel for part of the value as credit.", false, null],
  [/\b(?:fully )?(?:flexible|refundable|flex) (?:fare|ticket)s?\b|\bfull[- ]fare\b/i, "A flexible or fully refundable fare lets you change without a fee and get your money back to the way you paid. You still pay any fare difference on a change, and a no-show can cost a fee, so cancel before departure.", true, 0],
];
const CHANGE = /\b(?:chang\w*|rebook\w*|reschedul\w*|modif\w*|switch\w*|mov(?:e|ing) (?:my|the) (?:flight|date)|different (?:date|day|flight))\b/i;
const REFUND = /\b(?:refund\w*|cancel\w*|money back|get back|cash back|get cash|reimburs\w*)\b/i;

const moves = (fare) => (fare.change === "no" ? "no changes" : fare.change === 0 ? fare.changing : /^(?:[A-Z]{0,2}[$£€]|an? |about|from)/.test(fare.changing) ? `changes cost ${fare.changing}` : `changes ${fare.changing}`);
const canChange = (fare) => (fare.change === "no" ? "No" : "Yes");
function describe(fare) {
  const change = `Changes: ${fare.change === "no" ? "" : "allowed, "}${fare.changing}.`;
  const back = `Cancelling: ${fare.refunding}.`;
  return `${change} ${back}${fare.other.length ? ` Also: ${fare.other.join("; ")}.` : ""}`;
}
const values = (fare, name) => ({ fare: name, refundable: fare.refund === "yes" || (fare.refund === "fee" && !/credit|no refund/.test(fare.refunding)), change_fee: typeof fare.change === "number" ? fare.change : null, rules: [fare.change === "no" ? "changes not allowed" : `changes: ${fare.changing}`, `cancelling: ${fare.refunding}`, ...fare.other] });

function pickFares(text) {
  const airlines = [...new Set(FARES.filter(({ said }) => said.test(text)).map(({ airline }) => airline))];
  const at = (airline) => text.search(FARES.find((row) => row.airline === airline).said);
  return airlines.map((airline) => {
    const rows = FARES.filter((row) => row.airline === airline);
    // With several airlines, each fare name belongs to the airline before it.
    const next = Math.min(...airlines.map(at).filter((one) => one > at(airline)), text.length);
    const own = (airlines.length > 1 ? text.slice(at(airline), next) : text).replace(/\b(?:non-?|not )refundable\b|\bflights?\b/gi, " ");
    const bare = own.replace(new RegExp(rows[0].said.source, `${rows[0].said.flags}g`), " ");
    // The longest name that fits wins: Flex Plus before Flex.
    const fits = rows.map((row) => ({ row, hit: bare.match(row.kind)?.[0] ?? "" })).filter(({ hit }) => hit).sort((a, b) => b.hit.length - a.hit.length);
    const strong = fits.filter(({ hit }) => !/^(?:economy|main|standard|economy class)$/i.test(hit));
    return { airline, rows, named: (strong[0] ?? fits[0])?.row ?? (rows.length === 1 ? rows[0] : null) };
  });
}

const MONTHS = "january february march april may june july august september october november december".split(" ");
function dayIn(text) {
  const match = text.match(new RegExp(`\\b(${MONTHS.map((month) => `${month.slice(0, 3)}(?:${month.slice(3)})?`).join("|")})\\.? (\\d{1,2})\\b|\\b(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${MONTHS.map((month) => `${month.slice(0, 3)}(?:${month.slice(3)})?`).join("|")})\\b`, "i"));
  if (!match) return null;
  const month = MONTHS.findIndex((name) => name.startsWith((match[1] ?? match[4]).toLowerCase().slice(0, 3)));
  const year = Number(text.match(/\b(20\d\d)\b/)?.[1] ?? new Date().getUTCFullYear() + 1);
  return new Date(Date.UTC(year, month, Number(match[2] ?? match[3])));
}

export function fareRule({ fare = "", question = "" }) {
  const plain = (words) => words.replace(/\bNON-?REF\b/g, "non-refundable").replace(/\bCHG\b/g, "change").replace(/\b(?:CXL|CANX|CNX)\b/g, "cancel").replace(/(?<=[a-z]|FEE|REF)\s?\/\s?(?=[a-zA-Z]{3})/g, "; ");
  question = plain(question);
  fare = plain(fare);
  const text = [question, fare && !question.includes(fare) ? fare : ""].filter(Boolean).join("\n");
  if (!/[\p{L}\d]/u.test(text)) throw badInput("Name the airline and the fare, such as Delta Main Basic, or paste the fare's rules.");
  // A short last question, such as "Correct?", says nothing without the words before it.
  const last = question.split(/(?<=[.!?])\s+/).filter((part) => /\?/.test(part)).at(-1);
  const asked = last && last.split(/\s+/).length > 4 ? last : question || fare;
  const terms = fromTerms(text, asked);
  if (terms) return { fare: fare.slice(0, 120) || null, ...terms };
  const code = fromCode(text, asked);
  if (code) return code;

  const found = pickFares(text);
  const ahead = text.match(/\b(\d{1,3})[- ]days?\b[^.?!]{0,30}?\badvance\b|\badvance purchase\b[^.?!]{0,20}?\b(\d{1,3})[- ]days?\b/i);
  const flies = ahead && dayIn(text);
  if (flies) {
    const last = new Date(flies.getTime() - Number(ahead[1] ?? ahead[2]) * 86_400_000);
    const said = (date) => date.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
    return { fare: fare.slice(0, 120) || null, refundable: null, change_fee: null, rules: [`buy ${ahead[1] ?? ahead[2]} days ahead`], answer: `The latest day to buy is ${said(last)}, ${ahead[1] ?? ahead[2]} days before the ${said(flies)} departure.` };
  }
  const topic = TOPICS.find(([pattern]) => pattern.test(asked)) ?? TOPICS.find(([pattern]) => pattern.test(text));
  const general = topic && { fare: fare.slice(0, 120) || null, refundable: topic[2], change_fee: topic[3], rules: [], answer: topic[1] };
  if (!found.length) {
    if (general) return general;
    return { fare: fare.slice(0, 120) || null, refundable: null, change_fee: null, rules: [], verified: false, answer: `I have no published rules on record for ${(fare || question).trim().slice(0, 80)}, so I won't guess a fee. The fare conditions on the ticket or in the booking decide it. As a guide, the cheapest fares are non-refundable and either can't be changed or cost a fee, and flexible fares can be changed freely and refunded.` };
  }
  const naming = /\bname\b/i.test(asked) && found[0].rows.flatMap(({ other }) => other).find((one) => /\bname\b/i.test(one));
  if (naming) return { fare: found[0].airline, refundable: null, change_fee: null, rules: [naming], answer: `${/^\W*(?:can|could|may|is)\b/i.test(asked) ? "Yes, for a fee. " : ""}On ${found[0].airline}, ${naming}. Small spelling mistakes are usually corrected free or cheaply soon after booking.` };
  if (general && /(?<!\bafter )(?<!\bafter the )\b24[- ]hours?\b(?! before)|\b(?:ill(?:ness)?|sick\w*|died|death|medical)\b|\b(?:airline|carrier|they) (?:has |have )?moved\b|\bcancell?ed\b|\bname\b|\bno[- ]?show\b/i.test(asked) && !/\b(?:name|no[- ]?show)\b/i.test(asked.match(/name|no-?show/i) && found[0].named?.other.some((one) => /name|no-show/i.test(one)) ? asked : "")) return { ...general, fare: found[0].named ? `${found[0].airline} ${found[0].named.fare}` : found[0].airline };

  if (found.length > 1) {
    const rows = found.slice(0, 4).map(({ airline, rows: all, named }) => ({ airline, row: named ?? all.find(({ kind }) => kind.test("standard economy")) ?? all[0] }));
    const cost = ({ row }) => (row.change === "no" ? 1e4 : row.change === "fee" ? 150 : row.change);
    const back = ({ row }) => ({ yes: 0, fee: 1, credit: 2, no: 3 })[row.refund];
    const wantsBack = REFUND.test(asked) && !CHANGE.test(asked);
    const rank = wantsBack ? (row) => back(row) * 1000 + cost(row) / 100 : (row) => cost(row) * 10 + back(row);
    const sorted = [...rows].sort((a, b) => rank(a) - rank(b));
    const tie = wantsBack ? back(sorted[0]) === back(sorted[1]) : cost(sorted[0]) === cost(sorted[1]) && back(sorted[0]) === back(sorted[1]);
    return { ...values(sorted[0].row, `${sorted[0].airline} ${sorted[0].row.fare}`), answer: `${tie ? "They are about equally strict" : `${sorted[0].airline} is more flexible`}. ${rows.map(({ airline, row }) => `${airline} ${row.fare}: ${moves(row)}; ${row.refunding}`).join(". ")}.` };
  }

  const [{ airline, rows, named }] = found;
  // Two fares of one airline named together are compared.
  const both = rows.filter(({ kind }) => kind.test(text.replace(new RegExp(rows[0].said.source, "gi"), " ")));
  // "Which Qantas fare lets me change for free?" picks among all of them.
  const pick = /\bwhich\b[^?]*\b(?:fare|ticket|class)\b/i.test(asked) && both.length < 2 && rows.length > 1;
  if (pick) {
    const good = rows.filter((row) => (CHANGE.test(asked) ? row.change === 0 : row.refund === "yes" || row.refund === "fee"));
    if (good.length) return { ...values(good[0], `${airline} ${good[0].fare}`), answer: `${good.map(({ fare: name }) => name).join(" or ")}. ${rows.map((row) => `${airline} ${row.fare}: ${moves(row)}; ${row.refunding}`).join(". ")}.` };
  }
  if (both.length > 1 && /\bdifferen(?:ce|t)\b/i.test(asked)) return { ...values(both.at(-1), `${airline} ${both.at(-1).fare}`), answer: `They differ on changes and refunds. ${both.map((row) => `${airline} ${row.fare}: ${moves(row)}; ${row.refunding}${row.other.length ? `; ${row.other.join("; ")}` : ""}`).join(". ")}.` };
  if (both.length > 1 && /\b(?:or|vs\.?|versus|between|compare\w*|difference|which)\b/i.test(asked)) {
    const order = { yes: 0, fee: 1, credit: 2, no: 3 };
    const cost = (row) => (row.change === "no" ? 1e4 : row.change === "fee" ? 150 : row.change);
    const best = [...both].sort((a, b) => (REFUND.test(asked) && !CHANGE.test(asked) ? order[a.refund] - order[b.refund] || cost(a) - cost(b) : cost(a) - cost(b) || order[a.refund] - order[b.refund]))[0];
    return { ...values(best, `${airline} ${best.fare}`), answer: `${best.fare} is the safer choice if plans may change. ${both.map((row) => `${airline} ${row.fare}: ${moves(row)}; ${row.refunding}`).join(". ")}.` };
  }
  if (!named) {
    const list = rows.map((row) => `${row.fare}: ${moves(row)}. ${row.refunding[0].toUpperCase()}${row.refunding.slice(1)}`);
    const usual = rows.find(({ kind }) => kind.test("standard")) ?? rows[0];
    return { ...values(usual, airline), answer: `${/^\W*(?:are|is|can|do|does)\b/i.test(asked) && rows.length > 1 ? "Only some are. " : ""}It depends on the ${airline} fare. ${list.map((one) => one[0].toUpperCase() + one.slice(1)).join(". ")}. The fare conditions on the booking decide.` };
  }
  const name = `${airline === "Air France" && /\bklm\b/i.test(text) ? "KLM" : airline} ${named.fare}`;
  const yesNo = /^\W*(?:can|could|is|are|does|do|will|would|may|am)\b|^\W*if\b[^?]*\b(?:can|do|will|would|could|am) (?:i|we|they)\b/i.test(asked);
  const claim = /^\W*(?:please )?(?:true or false|verify|confirm|fact[- ]?check|check (?:that|if|whether|this))\b|\b(?:is (?:that|this|it) (?:right|true|correct|so)|right\?|correct\?|true\?)/i.test(asked);
  const denied = /\b(?:non-?refundable|not refundable|can'?t|cannot|no refund|not allowed|doesn'?t|isn'?t)\b/i.test(text.replace(asked, "").concat(claim ? asked : ""));
  // A fee that depends on the days left, applied to the days that are given.
  const days = text.match(/\b(\d{1,3})\s*days?\b/i)?.[1];
  const steps = days ? [...named.changing.matchAll(/(free) (\d+) or more|(\$\d+) (?:from (\d+) to (\d+)|within (\d+))/g)] : [];
  const step = steps.find(([, free, from, , low, high, last]) => (free ? Number(days) >= Number(from) : last ? Number(days) <= Number(last) : Number(days) >= Number(low) && Number(days) <= Number(high)));
  const today = step ? `At ${days} days before departure the fee is ${step[1] ? "nothing" : step[3]}. ` : "";
  const bag = /\bbags?\b|\bbaggage\b|\bluggage\b/i.test(asked) ? named.other.find((one) => /\bbags?\b|carry-on|personal item/i.test(one)) : null;
  const about = claim ? `${text} ${asked}` : asked;
  // A booking made in the last day falls under the 24-hour rule, whatever the fare.
  const recent = /\b(?:booked|bought|purchased)\b[^.?!]*\b(?:yesterday|today|this morning|last night|tonight|just now|hours? ago|minutes? ago)\b|\bjust (?:booked|bought)\b/i.test(text);
  const american = /^(?:American|Delta|United|Southwest|JetBlue|Alaska|Hawaiian|Frontier|Spirit|Allegiant)/.test(airline);
  const share = Number(named.refunding.match(/less (\d+)% of the fare/)?.[1] ?? 0);
  const paid = share ? text.match(/([$£€₦]|NGN|N)?\s?(\d[\d,]{2,})\s?(naira|dollars|euros|pounds)?/i) : null;
  const back = paid && REFUND.test(asked) ? Math.round(Number(paid[2].replaceAll(",", "")) * (1 - share / 100)).toLocaleString("en-US") : null;
  let lead = back ? `You would get about ${paid[1] ?? ""}${back}${paid[3] ? ` ${paid[3]}` : ""} back, which is the fare less ${share}%. ` : today;
  if (bag && yesNo) lead = /\b(?:no|cost extra|only)\b/i.test(bag) ? "No. " : "Yes. ";
  else if (recent && american && REFUND.test(text)) lead = "Yes, as long as you cancel within 24 hours of booking and departure is at least 7 days away. ";
  else if (/\b(?:pay|charged?|cost|lose|owe)\b[^?]*\b(?:anything|something|a fee)\b/i.test(asked)) lead = (CHANGE.test(asked) ? named.change === 0 : named.refund === "yes") ? "No fee. " : "Yes. ";
  else if (!lead && (yesNo || claim)) {
    const aboutChange = CHANGE.test(about) && !(REFUND.test(about) && about.search(REFUND) < about.search(CHANGE));
    const free = /\bfree\b|\bwithout (?:a |any )?(?:fee|charge|cost)|\bno (?:change )?(?:fee|charge)/i.test(about);
    const early = /\bfree\b/i.test(asked) && REFUND.test(asked) && named.other.some((one) => /free to cancel/i.test(one));
    if (early) lead = "Yes, when departure is far enough ahead. ";
    else if (claim && !aboutChange && /\bcash\b/i.test(about)) lead = named.refund === "yes" || (named.refund === "fee" && !/credit/i.test(named.refunding)) ? "Yes. " : "No. ";
    else if (/\b(?:credit|voucher)\b/i.test(asked) && !aboutChange) lead = named.refund === "credit" ? "Yes. " : named.refund === "no" && !/credit/i.test(named.refunding) ? "No. " : "";
    else if (aboutChange && claim && /\b(?:can'?t|cannot|not|never|no changes?)\b[^.?!]{0,25}\bchang|\bnon-?changeable|\bno changes?\b(?! fee)|\bchang\w*[^.?!]{0,20}\bnot (?:allowed|permitted)/i.test(about)) lead = named.change === "no" ? "Yes. " : "No. ";
    else if (aboutChange) lead = free ? (named.change === 0 ? "Yes, though you pay any fare difference. " : "No. ") : `${canChange(named)}. `;
    else if (REFUND.test(`${asked} ${claim ? text : ""}`) || /\bnon-?refundable\b/i.test(asked)) {
      const good = /no refund after/i.test(named.refunding) && !/\bwithin\b/i.test(asked) ? "No, not after the first 24 hours. " : named.refund === "yes" ? "Yes. " : named.refund === "fee" ? "Yes, for a fee. " : named.refund === "credit" ? "No, not in cash. " : "No. ";
      lead = /\bnon-?refundable\b|\bnot refundable\b/i.test(asked) || (claim && denied) ? (named.refund === "no" || named.refund === "credit" ? "Yes. " : "No. ") : good;
    }
  }
  const day = /\b24[- ]hours?\b/.test(text) ? "" : /^(?:American|Delta|United|Southwest|JetBlue|Alaska|Hawaiian|Frontier|Spirit|Allegiant)/.test(airline) ? " Any fare can be cancelled for a full refund within 24 hours of booking, when it was bought at least 7 days before departure." : "";
  return { ...values(named, name), answer: `${lead}${name}. ${describe(named)}${day} Fares change, so check the conditions shown on the booking.` };
}
