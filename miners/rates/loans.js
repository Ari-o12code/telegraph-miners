import { notCovered } from "../../lib/errors.js";

// Fixed rates of US Direct Loans by the July in which their year starts, set by the Department of Education:
// undergraduate, graduate unsubsidized, PLUS.
const DIRECT_LOANS = { 2020: [2.75, 4.3, 5.3], 2021: [3.73, 5.28, 6.28], 2022: [4.99, 6.54, 7.54], 2023: [5.5, 7.05, 8.05], 2024: [6.53, 8.08, 9.08], 2025: [6.39, 7.94, 8.94], 2026: [6.52, 8.07, 9.07] };
const LOAN_KINDS = ["undergraduate Direct Loans", "graduate Direct Unsubsidized Loans", "Direct PLUS Loans"];

// The most a lender may charge over prime on a variable-rate SBA 7(a) loan, by size (13 CFR 120.214).
const SBA_SPREADS = [[50_000, 6.5], [250_000, 6], [350_000, 4.5], [Infinity, 3]];
const UNITS = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6 };

export const isStudentLoan = (text) => /\bstudent loans?\b|\bdirect (?:subsidi[sz]ed|unsubsidi[sz]ed|plus|(?:under)?graduate)\b|\b(?:under)?graduate (?:direct )?loans?\b|\b(?:parent|grad(?:uate)?) plus\b|\bstafford\b/.test(text);
export const isSba = (text) => /\bsba\b|\b7 ?\(a\)|\b7a loans?\b/.test(text);
// Loans with no published average, whose rate usually moves with prime.
export const isPrimeBased = (text) => /\bheloc\b|\bhome equity\b|\b(?:small )?business (?:loan|line)|\bcommercial (?:and|&) industrial\b|\bc&i loan|\bconstruction loan|\bline of credit\b/.test(text);

const answer = (rate, fields, words) => ({ rate_pct: rate, unit: "percent", basis_points: Number((rate * 100).toFixed(2)), ...fields, answer: `${rate.toFixed(2)}%. ${words}` });

export function studentLoan(text, now) {
  if (/\bprivate\b|\bsofi\b|\bsallie\b|\bearnest\b|\brefinanc/.test(text)) throw notCovered("Private student loan rates have no public average. I have the federal Direct Loan rates.");
  const today = new Date(now).toISOString();
  const current = Number(today.slice(0, 4)) - (today.slice(5, 7) < "07" ? 1 : 0);
  const span = text.match(/\b(20\d\d) ?[-/] ?(?:20)?(\d\d)\b(?!-)/);
  const spanned = span && Number(span[2]) === (Number(span[1]) + 1) % 100 ? Number(span[1]) : null;
  const alone = text.match(/\b20\d\d\b/)?.[0];
  const start = spanned ?? (alone ? Math.min(Number(alone), current) : current);
  const rates = DIRECT_LOANS[start];
  if (!rates) throw notCovered("I have federal Direct Loan rates for loans made from July 2020 to June 2027.");
  const kind = /\bplus\b/.test(text) ? 2 : /(?<!under)grad(?:uate)?\b|professional/.test(text) ? 1 : 0;
  const others = kind === 0 ? ` Graduate loans are ${rates[1].toFixed(2)}% and PLUS loans ${rates[2].toFixed(2)}%.` : "";
  const fields = { series: `direct_loan_${["undergraduate", "graduate", "plus"][kind]}`, period: "school year", as_of: `${start}-07-01`, source: "US Department of Education" };
  return answer(rates[kind], fields, `That is the fixed rate on federal ${LOAN_KINDS[kind]} first paid out from July 1, ${start} to June 30, ${start + 1}, set by the US Department of Education.${others}`);
}

export function sbaLoan(text, prime) {
  const amount = text.match(/\$ ?([\d,]+(?:\.\d+)?) ?(k|m|million|thousand)?\b/);
  const size = amount ? Number(amount[1].replaceAll(",", "")) * (UNITS[amount[2]] ?? 1) : null;
  const spread = SBA_SPREADS.find(([most]) => (size ?? Infinity) <= most)[1];
  const rate = Number((prime.rate_pct + spread).toFixed(4));
  const bySize = SBA_SPREADS.map(([most, over]) => `${most === Infinity ? "over $350,000" : `up to $${most.toLocaleString("en-US")}`}: ${(prime.rate_pct + over).toFixed(2)}%`).join("; ");
  const fields = { series: "sba_7a_variable_max", period: prime.period, as_of: prime.as_of, source: `${prime.source}, and 13 CFR 120.214` };
  return answer(rate, fields, `That is the most a lender may charge on a variable-rate SBA 7(a) loan ${size ? `of $${size.toLocaleString("en-US")}` : "over $350,000"}: the US prime rate of ${prime.rate_pct}% plus ${spread} points. By size: ${bySize}.`);
}

export const primeBased = (prime) => ({ ...prime, answer: `${prime.answer} There is no official average for the kind of loan you asked about. Lenders usually set its rate as prime plus a margin, so prime is the base and not a quote.` });
