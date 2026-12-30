const CLASSES = { F: "full-fare first class", A: "first class", P: "first or premium class", J: "full-fare business class", C: "business class", D: "discounted business class", I: "discounted business class", Z: "discounted business class", R: "premium class", W: "premium economy", Y: "full-fare economy", B: "flexible economy", H: "economy", K: "discounted economy", L: "discounted economy", M: "economy", N: "discounted economy", Q: "discounted economy", S: "discounted economy", T: "discounted economy", U: "discounted economy", V: "discounted economy", X: "deeply discounted economy", G: "group or deeply discounted economy", E: "deeply discounted economy", O: "deeply discounted economy" };
// A fare basis code such as KLX14NR. It needs a digit pair or a marker, so that plain words don't count.
export function fromCode(text, asked) {
  const code = text.match(/\b(?=[A-Z\d]*\d)([A-Z][A-Z\d]{4,12})\b/g)?.find((one) => !/^(?:[A-Z]{1,3}\d{1,4}|COVID\d*|EU261|UK261|A3\d\d|B7\d\d)$/.test(one) && /(?:NR|OW|RT|AP|\d{1,2}[A-Z]|[A-Z]\d{2})/.test(one)) ?? text.match(/\b([A-Z]{1,9}(?:NR|OW|RT))\b/)?.[1];
  if (!code || (text.trim() !== code && !/\b(?:fare|basis|code|ticket|refund\w*|mean\w*|class)\b/i.test(text))) return null;
  const cabin = CLASSES[code[0]] ?? "an airline's own class";
  const rest = code.slice(1);
  const days = rest.match(/(?<!\d)(3|7|07|10|14|21|28|30|45|60)(?!\d)/)?.[1];
  const parts = [`${code[0]} is the booking class, usually ${cabin}`];
  if (/^H|^[A-Z]?H(?=[A-Z]*\d)/.test(rest)) parts.push("H points to high season");
  if (/^L|^[A-Z]?L(?=[A-Z]*\d)/.test(rest)) parts.push("L points to low season");
  const middle = rest.replace(/OW|RT$/g, "");
  if (/X/.test(middle)) parts.push("X points to midweek travel"); else if (/W/.test(middle)) parts.push("W points to weekend travel");
  if (days) parts.push(`${Number(days)} means it must be bought at least ${Number(days)} days before departure`);
  if (/OW/.test(rest)) parts.push("OW is one way"); if (/RT|(?<!N)R$/.test(rest) && !/NR/.test(rest)) parts.push("RT is a round trip");
  const locked = /NR|N(?=\d|$)/.test(rest);
  if (locked) parts.push("NR is non-refundable");
  if (/CH/.test(rest)) parts.push("CH is a child fare"); if (/IN(?=\d|$)/.test(rest)) parts.push("IN is an infant fare");
  const yes = /^\W*(?:is|can|does|will|are)\b/i.test(asked) && /\brefund/i.test(asked) ? (/\bnon-?refund/i.test(asked) ? (locked ? "Yes. " : "") : locked ? "No. " : /^[YFJ]/.test(code) ? "Usually yes. " : "Probably not, though the code doesn't say. ") : "";
  return { fare: code, refundable: locked ? false : /^[YFJ]$/.test(code[0]) ? true : null, change_fee: null, rules: parts, answer: `${yes}${code} reads like this: ${parts.join("; ")}. Airlines set their own codes, so the fare rules filed with it have the last word on fees.` };
}
