import { isStudentLoan } from "./loans.js";

const LENDERS = /\b(?:wells fargo|chase|bank of america|rocket|quicken|citi(?:bank)?|sofi|navy federal|pnc|truist|ally|capital one|discover|upstart|lendingclub|loandepot|better\.com|credit score|fico)\b/i;
// The ECB's "main refinancing rate" is another thing.
const REFINANCE = /(?<!main )(?<!\becb )(?<!\becb main )\brefi(?:nanc\w+)?\b/gi;
// "APR" is a rate unless a day or a year follows it, as in "Apr 9, 2026".
const APR = /\bapr\b(?! ?\d{1,2}(?:st|nd|rd|th)?,? (?:19|20)\d\d)(?!,? (?:19|20)\d\d)/gi;

// Turn ways of writing a rate that the readers don't know into ones they do,
// and note what the answer must say about them.
export function rewrite(input) {
  let text = input
    .replace(/(?<=[a-z0-9])_(?=[a-z0-9])/gi, " ")
    .replace(APR, "rate")
    .replace(/\bfedfunds\b/gi, "fed funds")
    .replace(/\b(\d{1,2})[- ]?y(?:rs?)?\b/gi, "$1-year")
    .replace(/\b(\d{1,2}) years?\b(?! ago)/gi, "$1-year")
    .replace(/\bfixed (\d{1,2}-year)\b/i, "$1 fixed");
  if (/^\s*pmms\s*$/i.test(text)) text = "30-year mortgage";
  const notes = [];
  if (LENDERS.test(text)) notes.push("That is the market average, and not one lender's or one borrower's quote.");
  if (text.search(REFINANCE) !== -1 && !/\becb\b|euro/i.test(text) && !isStudentLoan(text.toLowerCase())) {
    text = text.replace(REFINANCE, " ");
    notes.push("It covers loans to buy a home, so a refinance can differ.");
  }
  if (/\bused\b.*\b(?:car|auto|vehicle)/i.test(text)) notes.push("The Fed publishes no average for used cars.");
  const homeLoan = /\b(?:15|30)-year\b/i.test(text) && /\bfixed\b|\bbankrate\b|\bhome loan\b/i.test(text + (notes.some((note) => note.includes("refinance")) ? " fixed" : ""));
  if (homeLoan && !/mortgage|treasur|bond|note|yield|swap|\bfha\b|\bva\b/i.test(text)) text += " mortgage";
  return { text: text.replace(/\bbankrate(?:'s)?\b/gi, " ").replace(/\s+/g, " ").trim(), notes };
}
