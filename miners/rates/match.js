import { notCovered } from "../../lib/errors.js";
import { matchDebt } from "./debt.js";
import { readWhen } from "./when.js";

const SCOPE = "I cover the US bank prime rate, Freddie Mac 30 and 15-year mortgage averages, US Treasury yields, the average interest rate on Treasury debt, the Fed discount rate, fed funds, SOFR, OBFR, TGCR and BGCR, today or on a past date.";
const no = (reason) => notCovered(`${reason} ${SCOPE}`);

export const OTHER_PLACE = /\b(uk|u\.k|britain|british|england|euro|europe|european|ecb|euribor|canad\w*|india\w*|japan\w*|china|chinese|austral\w*|nigeria\w*|swiss|switzerland|sweden|swedish|norw\w*|brazil\w*|mexic\w*|korea\w*|hong kong|singapore|new zealand|south africa\w*|sonia|estr|saron|tona|libor)\b/;
export const OTHER_PRODUCT = /\b(credit card|auto|car|personal|student|heloc|home equity|jumbo|fha|va|usda|arm|adjustable|refinanc\w*|refi|multifamily|commercial (?:mortgage|property|real estate)|bankrate|mba|mortgage news daily|zillow|commercial paper|corporate|municipal|muni|payday|small business|sba|savings|cd|deposit)\b/;
const TENORS = { "1-month": /\b(1|one)[- ]?(mo|month)\b/, "3-month": /\b(3|three)[- ]?(mo|month)\b/, "6-month": /\b(6|six)[- ]?(mo|month)\b/ };
for (const [years, word] of [[1, "one"], [2, "two"], [3, "three"], [5, "five"], [7, "seven"], [10, "ten"], [20, "twenty"], [30, "thirty"]]) {
  TENORS[`${years}-year`] = new RegExp(`\\b(${years}|${word})[- ]?(yr|year|y)s?\\b`);
}
const tenorOf = (text) => {
  const found = Object.keys(TENORS).filter((tenor) => TENORS[tenor].test(text));
  if (found.length > 1) throw no("Ask for one maturity at a time.");
  return found[0];
};

// Map a request in words to one published series, or refuse. Never guess a near match.
export function matchRate(input, now) {
  const { when, rest } = readWhen(input.toLowerCase().replace(/[‐‑–—]/g, "-").replace(/\s+/g, " ").trim(), now);
  const series = matchSeries(rest.replace(/\s+/g, " ").trim(), when);
  if (when.month && !series.startsWith("debt_")) throw no("Give the day as well as the month.");
  return { series, ...when };
}

export function matchSeries(text, when) {
  if (OTHER_PLACE.test(text)) throw no("That rate is outside the United States or no longer published.");
  const debt = matchDebt(text);
  if (debt) return debt;

  const wanted = [];
  if (/\bsofr\b|secured overnight financing/.test(text)) wanted.push("sofr");
  if (/\bobfr\b|overnight bank funding/.test(text)) wanted.push("obfr");
  if (/\btgcr\b|tri-?party general collateral/.test(text)) wanted.push("tgcr");
  if (/\bbgcr\b|broad general collateral/.test(text)) wanted.push("bgcr");
  if (/\beffr\b|\bdff\b|fed(eral)? funds?\b/.test(text)) wanted.push("fedfunds");
  if (/\bprime\b|\bdprime\b/.test(text)) wanted.push("prime");
  if (/discount (window|rate)|primary credit/.test(text)) wanted.push("discount");
  if (/mortgage|\bpmms\b|\bmortgage(30|15)us\b/.test(text)) wanted.push("mortgage");
  if (/treasur|\bt-?(note|bond|bill)\b|\bcmt\b|constant maturity|\bdgs\d+\b|\btips\b/.test(text)) wanted.push("treasury");
  if (wanted.length > 1) throw no("Ask for one rate at a time.");
  if (when.weekly && !["prime", "discount", "fedfunds", "mortgage"].includes(wanted[0])) throw no("I have weekly averages for the prime rate, the discount rate and fed funds only.");
  if (wanted.length === 0) throw no("I don't recognise that rate.");
  if (OTHER_PRODUCT.test(text)) throw no("I have no published source for that kind of rate.");

  switch (wanted[0]) {
    case "sofr": {
      const days = text.match(/\b(30|90|180)[- ]?days?\b/);
      if (days) return `sofr_${days[1]}d`;
      if (/\bindex\b|\bterm\b|average|month/.test(text)) throw no("For SOFR I have the overnight rate and the 30, 90 and 180-day averages.");
      return "sofr";
    }
    case "fedfunds": {
      const target = /target|range|upper|lower|bound|limit/.test(text);
      if (!target) return "effr";
      if (when.weekly) throw no("The fed funds target has no weekly average.");
      const upper = /upper|top|high/.test(text);
      const lower = /lower|bottom|low\b/.test(text);
      if (upper === lower) throw no("The fed funds target is a range, so ask for its upper or lower limit.");
      return upper ? "target_upper" : "target_lower";
    }
    case "mortgage": {
      const tenor = /mortgage15us/.test(text) ? "15-year" : /mortgage30us/.test(text) ? "30-year" : undefined;
      if (tenor === "15-year" || /\b(15|fifteen)[- ]?(yr|year|y)s?\b/.test(text)) return "pmms15";
      if (tenor === "30-year" || tenorOf(text) === "30-year") return "pmms30";
      throw no("For mortgages, ask for the 30-year or 15-year fixed average.");
    }
    case "treasury": {
      if (/bill|secondary market|auction|coupon|average interest|spread|curve/.test(text)) throw no("For Treasuries I have constant maturity yields only.");
      const code = text.match(/\bdgs(\d+)\b/);
      const tenor = code ? `${code[1]}-year` : tenorOf(text);
      if (!tenor || !TENORS[tenor]) throw no("Say which Treasury maturity, for example 10-year.");
      const real = /\btips\b|inflation|\breal\b/.test(text);
      if (real && !["5-year", "7-year", "10-year", "20-year", "30-year"].includes(tenor)) throw no("Inflation-indexed yields come in 5, 7, 10, 20 and 30-year maturities.");
      return `${real ? "tips" : "cmt"}_${tenor}`;
    }
    default:
      return wanted[0];
  }
}
