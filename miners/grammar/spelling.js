import { COMMON, WORDS } from "./words.js";

// Names, brands and short forms that the list lacks.
const ALSO = new Set("ok online email emails website websites internet blog blogs app apps wifi smartphone smartphones laptop laptops login logout username password cannot covid ai pdf url html css api sms tv usa uk eu un pm am mr mrs ms dr jr sr vs etc eg ie mum mums okay hi hey lol inbox reboot startup startups podcast podcasts selfie hashtag workflow offline download downloads upload uploads software database databases dataset datasets metadata timeline deadline deadlines checklist onboarding refund laptop bitcoin ethereum crypto blockchain tokenise tokenize programme programmes colour colours favour favourite honour labour neighbour neighbours neighbourhood behaviour organise organised organising organisation organisations recognise recognised realise realised realising analyse analysed centre centres theatre metre metres litre litres travelled travelling cancelled cancelling modelling licence defence grey tyre tyres cheque cheques catalogue dialogue enrol fulfil jewellery storey pyjamas aluminium maths whilst amongst towards healthcare childcare multi non pre co anti".split(" "));
// Looks a word up in the sorted list by halving, so nothing is built at the start.
function listed(word) {
  let [low, high] = [0, WORDS.length - 1];
  while (low < high) {
    const middle = (low + high) >> 1;
    const start = WORDS.lastIndexOf(" ", middle);
    const end = WORDS.indexOf(" ", middle + 1);
    const seen = WORDS.slice(start + 1, end);
    if (seen === word) return true;
    if (seen < word) low = end; else high = start;
  }
  return false;
}
export const isWord = (word) => listed(word) || ALSO.has(word) || (/(?:s|ed|ing|ly|er|un|re)$/.test(word) && word.length > 6 && /^(?:un|re|non|pre|over|out|mis|dis)/.test(word) && listed(word.replace(/^(?:un|re|non|pre|over|out|mis|dis)/, ""))) || (word.endsWith("ise") && listed(word.replace(/ise$/, "ize"))) || (/is(?:ed|es|ing|ation|ations)$/.test(word) && listed(word.replace(/is(?=(?:ed|es|ing|ations?)$)/, "iz")));

const VOWEL = /[aeiouy]/;
// The cost of turning a slip into a word. Swapped, doubled and dropped letters are the usual slips.
function cost(from, to, most) {
  const rows = [Array.from({ length: to.length + 1 }, (_, at) => at * 0.95)];
  for (let i = 1; i <= from.length; i += 1) {
    const row = [i * 1.05];
    let least = row[0];
    for (let j = 1; j <= to.length; j += 1) {
      const [a, b] = [from[i - 1], to[j - 1]];
      let best = rows[i - 1][j - 1] + (a === b ? 0 : VOWEL.test(a) && VOWEL.test(b) ? 0.8 : /^(?:sc|cs|ck|kc|sz|zs|gj|jg|mn|nm|vw|fv|vf|dt|td)$/.test(a + b) ? 0.95 : 1.2);
      best = Math.min(best, rows[i - 1][j] + (from[i - 2] === a ? 0.55 : 1.05), row[j - 1] + (to[j - 2] === b ? 0.55 : 0.95));
      if (i > 1 && j > 1 && a === to[j - 2] && from[i - 2] === b) best = Math.min(best, rows[i - 2][j - 2] + 0.7);
      row.push(best);
      least = Math.min(least, best);
    }
    if (least > most) return Infinity;
    rows.push(row);
  }
  return rows[from.length][to.length];
}
const lettersOf = (word) => { let bits = 0; for (let at = 0; at < word.length; at += 1) bits |= 1 << (word.charCodeAt(at) - 97); return bits; };
const count = (bits) => { let total = 0; for (let left = bits; left; left &= left - 1) total += 1; return total; };
let common;
export function nearest(word) {
  common ??= COMMON.split(" ");
  const own = lettersOf(word);
  let [best, value] = [null, word.length < 5 ? 1.25 : word.length < 8 ? 2.05 : 2.6];
  for (const one of common) {
    if (one.length - word.length > 2 || word.length - one.length > 2) continue;
    const start = one[0] === word[0] ? 0 : one[0] === word[1] || one[1] === word[0] ? 0.35 : 0.9;
    if (count(own ^ lettersOf(one)) > (start > 0.5 ? 2 : 4)) continue;
    if (start > 0.5 && word.length < 5) continue;
    const seen = cost(word, one, value - start) + start + (one.at(-1) === word.at(-1) ? 0 : 0.12) + (one.length < 4 ? 0.2 : 0);
    if (seen < value) [best, value] = [one, seen];
  }
  if (best) return best;
  // Two words run together.
  for (let at = 2; at < word.length - 1; at += 1) if (common.includes(word.slice(0, at)) && common.includes(word.slice(at)) && word.length > 6) return `${word.slice(0, at)} ${word.slice(at)}`;
  return null;
}

// The right spelling of a word that is in no list, or null when it stands.
export function respell(word, first) {
  if (!/^[a-z]{3,24}$/i.test(word) || /^[A-Z]{2,}$|[a-z][A-Z]/.test(word)) return null;
  const low = word.toLowerCase();
  if (isWord(low) || (/^[A-Z]/.test(word) && !first)) return null;
  const right = nearest(low);
  return right && (!first || /^[a-z]/.test(word) || cost(low, right, 2) < 1.3) ? right : null;
}
