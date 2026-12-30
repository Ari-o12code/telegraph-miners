// Risk signs in a described payment. Each has a weight, a pattern and the words to report.
const SIGNS = [
  [0.95, /\b(?:sanctioned|OFAC|SDN list|embargoed)\b/i, "a sanctioned party or place"],
  [0.85, /\b(?:tornado(?: cash)?|mixer|mixing service|tumbler|coinjoin|chipmixer|sinbad|blender\.io)\b/i, "a mixer, which hides where money came from"],
  [0.85, /\b(?:darknet|dark ?web|ransomware|stolen (?:card|funds|crypto|credentials)|hack(?:ed|er)?(?:'s)? (?:wallet|address|funds)|known (?:scam|drainer|phishing|fraud)\w*|exploit(?:er|ed)?|drainer)\b/i, "a tie to crime or theft"],
  [0.8, /\b(?:guaranteed (?:returns?|profits?)|double your|pay(?:ing)? (?:a )?(?:fee|tax) to (?:release|unlock|withdraw|claim)|unlock (?:my|your|the) (?:winnings|funds|account)|gift cards?|romance|met (?:him|her|them)? ?online|safe account)\b/i, "a pattern that scams use"],
  [0.75, /\b(?:just (?:below|under)|structur\w+|smurf\w*|split (?:into|across|up)|avoid (?:the )?report\w*)\b/i, "amounts kept under a reporting limit"],
  [0.75, /\b(?:unlimited|infinite|max(?:imum|uint256)?|2\^256)[\w\s-]{0,20}\b(?:approv\w*|allowance|spend\w*)|setApprovalForAll|approv\w+[\w\s]{0,20}(?:unlimited|infinite)\b/i, "an unlimited token approval"],
  [0.75, /\b(?:deposit|rent|down ?payment|advance|fee)\b[^]{0,80}\b(?:not|never|haven't|without) (?:yet )?(?:seen|seeing|viewed|viewing|visited|met|meeting)\b|\b(?:landlord|seller|owner|agent) (?:is|lives|says (?:he|she|they)(?:'s| is| are)) (?:abroad|overseas|away|out of the country)\b/i, "money asked for before the thing can be seen, as in rental and sale scams"],
  [0.65, /\b(?:token|coin|memecoin|contract|pool)\b[^.]{0,60}\b(?:launched|created|deployed|listed)\b[^.]{0,20}\b(?:minutes?|hours?|today|yesterday)\b|\b(?:new(?:ly)?|just)[- ](?:launched|created|deployed|listed) (?:token|coin|memecoin|contract|pool)\b/i, "a token only just launched, the kind most often pulled"],
  [0.5, /\b(?:low|thin|tiny|little|shallow) liquidity\b|\bliquidity (?:of|is|at)? ?(?:only )?\$?(?:\d{1,2}(?:,\d{3})|\d{1,5}|\d{1,2}k)\b(?![,\d]|k|m| ?(?:million|billion))/i, "too little liquidity to sell again"],
  [0.7, /\b(?:seed phrase|private key|remote access|AnyDesk|TeamViewer)\b/i, "a request that only thieves make"],
  [0.65, /\b(?:changed|new|updated) (?:bank|payment|account|beneficiary|wire) (?:details|instructions|account|info\w*)|\b(?:CEO|director|boss)\b[^.]{0,40}\b(?:urgent|immediately|gift|wire)/i, "changed payment details, as in invoice fraud"],
  [0.55, /\bzero[- ]value transfers?|\b(?:0|zero) (?:ETH|USDT|USDC|tokens?) transfers?|address poisoning|look-?alike address/i, "the marks of address poisoning"],
  [0.55, /\b(?:rapid|velocity|burst|back[- ]to[- ]back|within (?:\w+ )?(?:minutes?|seconds?|an hour))\b|\b\d+ (?:transactions|transfers|payments|purchases|attempts|authori[sz]ations|charges|withdrawals)\b.{0,25}\b(?:minutes?|seconds?|hour)\b/i, "many payments in a short time"],
  [0.5, /\b(?:VPN|proxy|Tor (?:exit|node|browser|network)|anonym\w+)\b/i, "a hidden location"],
  [0.5, /\b(?:billing|shipping|IP|card|issuing)\b[^.]{0,50}\b(?:mismatch\w*|differ\w*|doesn't match|does not match|don't match|another country|different (?:country|address))\b|\bmismatch\w*\b/i, "details that don't match each other"],
  [0.5, /\b(?:failed|declined) (?:attempts?|tries|transactions?|payments?|CVV|authori[sz]ation)\b/i, "failed tries before it"],
  [0.7, /\bcard testing\b|\b(?:\d{2,}|many|several|multiple|different) (?:different )?cards?(?: numbers)?\b/i, "many cards from one place, as in card testing"],
  [0.45, /\b(?:never|not) (?:used|seen|paid|sent|interacted|transacted)\b|\bfirst[- ]time\b|\bnew (?:recipient|payee|beneficiary|device|wallet|address|account|customer|user|merchant)\b|\bunknown (?:recipient|payee|wallet|address|contract|merchant|device|sender)\b|\b(?:opened|created|registered) (?:today|yesterday|\d+ (?:hours?|days?|minutes?) ago)\b/i, "someone or something new to the sender"],
  [0.45, /\bunverified (?:contract|source|merchant|seller|token)\b|\bno (?:audit|published source)\b/i, "an unverified contract or seller"],
  [0.45, /\b(?:offshore|shell company|high[- ]risk (?:country|jurisdiction)|tax haven|Iran|North Korea|DPRK|Syria|Cuba|Myanmar|crypto exchange|money (?:order|transfer))\b/i, "a place or service that needs extra checks"],
  [0.4, /\b(?:\d+(?:\.\d+)?x|\d+ times|far (?:above|more|larger)|much (?:larger|higher)|unusual(?:ly)?|out of (?:pattern|character)|exceeds? (?:the|their|his|her) (?:usual|average|normal|typical))\b/i, "an amount or habit out of the ordinary"],
  [0.35, /\b(?:urgent\w*|immediately|right (?:now|away)|pressur\w+)\b/i, "pressure to act fast"],
  [0.25, /\b(?:[1-4](?::\d\d)? ?a\.?m\.?|0[1-4]:\d\d|midnight|middle of the night)\b/i, "an odd hour"],
  [0.25, /\b(?:(?<!tornado )cash (?:deposit|withdrawal)|irreversible|wire transfer)\b/i, "a kind of payment that is hard to reverse"],
];
const CALMS = [
  [/\b(?:known|trusted|usual|same|registered|recogni[sz]ed) (?:device|payee|recipient|merchant|address|vendor|supplier|customer|wallet|location|IP|counterparty)\b/i, "a known party or device"],
  [/\b(?:recurring|regular|monthly|salary|payroll|rent|subscription|utility bill|grocer\w*|coffee)\b/i, "an ordinary, regular payment"],
  [/\b(?:3-?D ?Secure|3DS|2FA|two[- ]factor|OTP|verified (?:customer|merchant|identity|business)|KYC(?:'d)?[- ](?:verified|passed|complete\w*)|passed KYC|CVV match\w*|AVS match\w*)\b/i, "a passed identity or card check"],
  [/\b(?:matches|consistent with|in line with|within)\b[^.]{0,30}\b(?:usual|normal|typical|average|history|profile|pattern|limit)\b/i, "a match with past habits"],
  [/\b(?:Uniswap|Aave|Lido|Curve|Compound|OpenSea|Coinbase|Kraken|Binance)\b/i, "a well-known service"],
];
// "No VPN" and "not sanctioned" are good news.
const DENIED = /\b(?:no|not|without|isn't|wasn't|never been|nor|free of|zero)\b[\s\w,/-]{0,30}$/i;
// "Is it a scam?" asks for a sign and doesn't give one.
const QUESTION = /(^|[.!?:]\s+)(?:is|are|was|does|do|did|can|could|should|would|will|has)\b[^.?!$€£\d]{0,100}\?/gi;
const REPORT_LIMIT = 10_000;

function amountsIn(text) {
  return [...text.matchAll(/(?:[$£€₦]|\b(?:USD|EUR|GBP|USDT|USDC)\s?)(\d[\d,]*(?:\.\d+)?)\s?(k|m|million)?\b|\b(\d[\d,]*(?:\.\d+)?)\s?(k|m|million)?\s?(?:USD[TC]?|dollars|euros?|pounds)\b/gi)]
    .map(([, a, unit, b, other]) => Number((a ?? b).replaceAll(",", "")) * ({ k: 1e3, m: 1e6, million: 1e6 }[(unit ?? other)?.toLowerCase()] ?? 1)).filter(Number.isFinite);
}

// Two addresses that start and end alike but differ in the middle.
export function lookAlike(addresses) {
  for (const [i, one] of addresses.entries()) for (const two of addresses.slice(i + 1)) if (one !== two && one.slice(0, 6) === two.slice(0, 6) && one.slice(-4) === two.slice(-4)) return [one, two];
  return null;
}

export function readSigns(given) {
  const text = given.replace(QUESTION, "$1");
  const signals = [];
  for (const [weight, pattern, note] of SIGNS) {
    const all = [...text.matchAll(new RegExp(pattern.source, `${pattern.flags}g`))];
    if (all.some(({ index }) => !DENIED.test(text.slice(Math.max(0, index - 45), index)))) signals.push({ weight, note });
  }
  const amounts = amountsIn(text);
  const near = amounts.filter((amount) => amount >= REPORT_LIMIT * 0.9 && amount < REPORT_LIMIT);
  const many = Number(text.match(/\b(\d+|two|three|four|five|six|seven|eight|nine|ten|several|multiple)\b[\w\s]{0,25}\b(?:deposits?|transfers?|payments?|transactions|withdrawals)\b/i)?.[1]?.replace(/\D+/, "3") ?? 0);
  if ((near.length >= 2 || (near.length === 1 && many >= 2)) && !signals.some(({ note }) => note.startsWith("amounts kept"))) signals.push({ weight: 0.75, note: "amounts kept under a reporting limit" });
  if (Math.max(0, ...amounts) >= 50_000) signals.push({ weight: 0.3, note: "a large amount" });
  return { signals, calms: CALMS.filter(([pattern]) => pattern.test(text)).map(([, note]) => note) };
}

export const combine = (signals, calms = []) => {
  const risk = 1 - signals.reduce((left, { weight }) => left * (1 - weight), 1);
  const eased = Math.max(...signals.map(({ weight }) => weight), 0) >= 0.7 ? risk : risk * 0.65 ** calms.length;
  return Math.round(Math.min(0.98, Math.max(0.05, eased)) * 100) / 100;
};
export const levelOf = (score) => (score >= 0.85 ? "critical" : score >= 0.6 ? "high" : score >= 0.3 ? "medium" : "low");

const CHOICE = /\bwhich\b[^?:]{0,80}(?:\bof (?:these|them|the following)\b|\b(?:risk\w*|suspicious|problem\w*|fraud\w*|unsafe|dangerous|worst|flag\w*|block\w*|safest|concern\w*|worr\w+|review\w*|scam\w*)\b)/i;
// The payments that a request asks to choose between.
export function optionsIn(request) {
  const text = request.replace(/\s+/g, " ").trim();
  const ask = text.match(CHOICE);
  if (!ask) return [];
  const [before, rest] = [text.slice(0, ask.index).trim(), text.slice(ask.index)];
  const listed = rest.match(/[:?]\s*(\S.{8,})$/)?.[1] ?? "";
  for (const list of [listed, before]) {
    const marked = list.split(/(?:^|[\s;,])(?:option |payment |transaction )?\(?(?:[1-9]|[A-Fa-f])[).:]\s+/i);
    const parts = marked.length > 2 ? marked : /;/.test(list) ? list.split(/;/) : list.split(/,\s+(?:or\s+|and\s+)?|\s+or\s+/i);
    const clean = parts.map((part) => part.replace(/^(?:or|and)\s+/i, "").replace(/[\s,;.?!]+$/, "").trim()).filter((part) => /\S\s+\S/.test(part));
    if (clean.length > 1 && clean.length < 7) return clean;
  }
  return [];
}
// The riskiest of them by the signs above. Null when two are level.
export function riskiest(options) {
  const rated = options.map((option) => { const { signals, calms } = readSigns(option); return { option, score: combine(signals, calms) }; }).sort((a, b) => b.score - a.score);
  return rated.length > 1 && rated[0].score > rated[1].score ? rated[0].option : null;
}
