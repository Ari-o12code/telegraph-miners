const SIZES = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, mm: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, tn: 1e12, trillion: 1e12 };
const AMOUNT = /(?<![\w.,])[$€£]?\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(thousand|million|billion|trillion|mn|mm|bn|tn|[kmb])?(?![\w]|[.,]\d)\s*(%|percent|per cent)?/gi;
const SAYS = [
  ["floor", /\bminimum\b|\bat least\b|\brequire\w*|\bpromis\w*|\btarget\w*|\bthreshold\b|\bfloor\b|\bcovenant\b|\bpledges to\b|\bcommit\w*|\bmust\b|\bpolicy\b/gi],
  ["price", /\beach\b|\bper (?:token|coin|unit)\b|\bapiece\b|\bpeg(?:ged)?\b|\bpriced?\b|\bpar\b|\bredeem\w*/gi],
  ["owed", /\bow(?:e|es|ed|ing)\b|\bliabilit\w*|\bpayables?\b|\bunsettled\b|\bunpaid\b|\bencumber\w*|\blien\b|\bloans?\b|\bborrow\w*|\bdebts?\b|\brestricted\b|\bdeduct\w*|\btaken? off\b|\bsubtract\w*|\bexclud\w*|\bpledged\b|\bpending (?:withdrawals?|redemptions?)\b/gi],
  ["supply", /\btokens?\b|\bcirculat\w*|\boutstanding\b|\bsupply\b|\bissued\b|\bminted\b|\bcoins?\b/gi],
  ["held", /\breserves?\b|\bcash\b|\btreasur\w*|\bt-bills?\b|\bbills?\b|\bdeposits?\b|\bbonds?\b|\bhold\w*|\bheld\b|\bassets?\b|\bcommercial paper\b|\brepos?\b|\bbank\b|\bcustod\w*|\bcollateral\b|\bmoney market\b/gi],
];

// What an amount is, by the nearest words in its own part of the sentence.
function kindOf(part, at, end) {
  let best = [Infinity, null];
  for (const [kind, words] of SAYS) for (const { index, 0: word } of part.matchAll(words)) {
    const gap = index >= end ? index - end : at - index - word.length;
    if (gap >= 0 && gap < best[0]) best = [gap, kind];
  }
  return best[1];
}

function sums(text) {
  const found = { floor: [], price: [], owed: [], supply: [], held: [], total: [] };
  for (const part of text.replace(/\s+/g, " ").split(/(?<=[\w%)])[.;?!]\s+|,\s+(?=(?:and|but|while|with|less|plus)\b)|\s+(?=against\b|versus\b)|,\s+(?=[$€£]?\d)|\s+and\s+(?=[$€£]?\d)/)) {
    for (const match of part.matchAll(AMOUNT)) {
      const [whole, digits, size, share] = match;
      const value = Number(digits.replaceAll(",", "")) * (SIZES[size?.toLowerCase()] ?? 1);
      if (!share && !size && /^(?:19|20)\d\d$/.test(digits)) continue;
      const kind = kindOf(part, match.index, match.index + whole.length);
      if (share) { if (kind !== "floor" && !/coverage|ratio|backing/i.test(part)) return null; found.floor.push(value); continue; }
      if (!kind || kind === "floor") { if (size || value > 31) return null; continue; }
      if (kind === "price" && value > 100_000) return null;
      if (kind === "held" && /\btotal\b/i.test(part)) found.total.push(value); else found[kind].push(value);
    }
  }
  return found;
}

const big = (value) => { const [size, name] = value >= 1e9 ? [1e9, " billion"] : value >= 1e6 ? [1e6, " million"] : [1, ""]; return `${Number((value / size).toFixed(size === 1 ? 2 : 3)).toLocaleString("en-US", { maximumFractionDigits: 3 })}${name}`; };
const share = (value) => `${Number(value.toFixed(2))}%`;

// Coverage worked out from a reserve report given in the question. Null unless every figure in it has a clear part to play.
export function coverage(asset, question) {
  if (!/\bcover\w*|\bback(?:ed|ing)\b|\bratio\b|\b\w*collaterali[sz]\w*|\benough\b|\bsufficient\b|\bshortfall\b|\bsurplus\b/i.test(question)) return null;
  const found = sums(question);
  if (!found || found.supply.length !== 1 || found.price.length > 1 || found.floor.length > 1 || found.total.length > 1) return null;
  const add = (list) => list.reduce((sum, value) => sum + value, 0);
  const gross = found.total[0] ?? add(found.held);
  const owed = add(found.owed);
  const due = found.supply[0] * (found.price[0] ?? 1);
  if (!(gross > owed) || !(due > 0) || due / gross > 50 || gross / due > 50) return null;
  const net = gross - owed;
  const ratio = (net / due) * 100;
  const floor = found.floor[0] ?? 100;
  const enough = ratio >= floor;
  const gap = Math.abs(net - (due * floor) / 100);
  const parts = `${found.total.length || found.held.length === 1 ? "" : `Reserves add up to ${found.held.map(big).join(" + ")} = ${big(gross)}. `}${owed ? `Net reserves are ${big(gross)} - ${found.owed.map(big).join(" - ")} = ${big(net)}. ` : ""}`;
  const answer = `${share(ratio)} of the circulating supply is covered, which is ${enough ? "enough" : "not enough"}: ${found.floor.length ? `the minimum is ${share(floor)}` : "full backing needs 100%"}. ${parts}${big(net)} / ${big(due)} = ${share(ratio)}. That is ${big(gap)} ${enough ? "above" : "short of"} the ${big((due * floor) / 100)} needed.`;
  return { asset, attested_reserve: net, unit: "as given", coverage_pct: Number(ratio.toFixed(4)), minimum_pct: floor, meets_minimum: enough, whole: true, source: "the figures in the question", as_of: new Date().toISOString(), answer };
}
