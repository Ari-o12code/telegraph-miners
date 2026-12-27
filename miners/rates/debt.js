import { notCovered } from "../../lib/errors.js";

// The security types in the Treasury's monthly average interest rate table, most specific first.
const KINDS = [
  ["savings_inflation", "United States Savings Inflation Securities", /savings inflation/],
  ["account_inflation", "Government Account Series Inflation Securities", /government account series inflation/],
  ["account", "Government Account Series", /government account series/],
  ["local", "State and Local Government Series", /state and local government series|\bslgs\b/],
  ["savings", "United States Savings Securities", /savings (?:securities|bonds?)/],
  ["nonmarketable", "Total Non-marketable", /non-?marketable/],
  ["marketable", "Total Marketable", /\bmarketable/],
  ["ffb", "Federal Financing Bank", /federal financing bank/],
  ["spv", "Special Purpose Vehicle", /special purpose vehicle/],
  ["domestic", "Domestic Series", /domestic series/],
  ["foreign", "Foreign Series", /foreign series/],
  ["tips", "Treasury Inflation-Protected Securities (TIPS)", /\btips\b|inflation-?(?: ?protected| ?indexed)/],
  ["frn", "Treasury Floating Rate Notes (FRN)", /floating[- ]rate|\bfrns?\b/],
  ["bills", "Treasury Bills", /\b(?:t-?|treasury )bills?\b/],
  ["notes", "Treasury Notes", /\b(?:t-?|treasury )notes?\b/],
  ["bonds", "Treasury Bonds", /\b(?:t-?|treasury )bonds?\b/],
  ["total", "Total Interest-bearing Debt", /interest-bearing|(?:national|public|federal|government|treasury) debt/],
];
const ONLY_HERE = new Set(["total", "marketable", "nonmarketable", "account"]);
const TENOR = /\b(?:\d+|one|two|three|five|seven|ten|twenty|thirty)[- ]?(?:yr|year|y|mo|month|week)s?\b/;

export const DEBT_NAMES = Object.fromEntries(KINDS.map(([key, name]) => [`debt_${key}`, name]));

// The average rate the government pays on its debt, or null when the text asks for something else.
export function matchDebt(text) {
  const kind = KINDS.find(([, , pattern]) => pattern.test(text))?.[0];
  if (!kind || TENOR.test(text)) return null;
  const averaged = /\b(?:average|avg|mean)\b/.test(text) && /\b(?:interest|rate|paid|pays|coupon)\b/.test(text);
  if (!averaged && !(ONLY_HERE.has(kind) && /\b(?:interest|rate)\b/.test(text))) return null;
  if (/\b(?:yield|auction|real)\b/.test(text)) throw notCovered("For that kind of security I have the average interest rate the Treasury reports each month, not a yield or an auction result.");
  return `debt_${kind}`;
}
