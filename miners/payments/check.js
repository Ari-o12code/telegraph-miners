import { badInput } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";
import { CANADA, LETTERS, NIGERIA, NIGERIAN, ROUTING, SORT, TESTS, paymentAdvice } from "./banks.js";
import { NETWORKS, checkIban, checkNuban, checkRouting, ibanLength, luhn, luhnDigit, networkOf } from "./numbers.js";

const LIMIT = "This checks the form of the number and who it was given to. It can't show whether the account or card is open or has money.";
const place = (code) => { try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code; } catch { return code; } };
const SMALL = new Set(["the", "of", "and", "de", "do", "da", "del", "la"]);
const KEEP = { jpmorgan: "JPMorgan", plc: "PLC", usa: "USA", hsbc: "HSBC", uba: "UBA", pnc: "PNC", bnp: "BNP", ing: "ING", us: "US", uk: "UK", "n.a": "N.A", na: "N.A.", td: "TD", dbs: "DBS", icici: "ICICI", hdfc: "HDFC", bbva: "BBVA", usaa: "USAA", fsb: "FSB", ab: "AB", ag: "AG", se: "SE", sa: "SA", nv: "NV", bv: "BV" };
const theCountry = (name) => (/^(?:United|Netherlands|Philippines|Czech|Bahamas|Maldives|Gambia)/.test(name) ? `the ${name}` : name);
const title = (name) => (name === name.toUpperCase() ? name.toLowerCase().replace(/(^|[\s.&(/-])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase()).replace(/[\p{L}]+(?:\.[\p{L}]\b)?/gu, (word, at) => KEEP[word.toLowerCase()] ?? (at > 0 && SMALL.has(word.toLowerCase()) ? word.toLowerCase() : word)) : name);
const base = { network: null, issuing_bank: null, issuing_country: null, valid: null, card_type: null };

// The longest matching prefix in the issuer list, which is cut into files by the first three digits.
async function listed(files, digits) {
  if (!files) return null;
  const response = await files.fetch(new Request(`https://bins.local/${digits.slice(0, 3)}.txt`));
  if (response.status !== 200) { await response.body?.cancel(); return null; }
  const rows = `\n${await response.text()}`;
  for (let length = Math.min(8, digits.length); length >= 6; length -= 1) {
    const at = rows.indexOf(`\n${digits.slice(0, length)}|`);
    if (at === -1) continue;
    const [prefix, brand, type, level, issuer, country, other] = rows.slice(at + 1, rows.indexOf("\n", at + 1) === -1 ? undefined : rows.indexOf("\n", at + 1)).split("|");
    return { prefix, brand, type: type.toLowerCase(), level, issuer, country, other };
  }
  return null;
}

const asksWho = (question) => /^\W*(?:which|what|who|whose)\b(?!.*\b(?:valid|check digit)\b)/i.test(question);
const owner = (question, bank) => (asksWho(question) && bank ? `${bank}. ` : "");
// What a question claims about the number, judged against what was found.
const same = (a, b) => { const words = (text) => text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((word) => word.length > 2 && !/^(?:the|and|bank|plc|ltd|limited|inc|corp|national|association|company)$/.test(word)); const [one, two] = [words(a), words(b)]; return one.some((word) => two.some((other) => other === word || (word.length > 4 && (other.startsWith(word) || word.startsWith(other))))); };
function claims(question, found) {
  const out = [];
  const asked = NETWORKS.filter(([pattern]) => pattern.test(question)).map(([, name]) => name);
  if (asked.length === 1 && found.network && asked[0] !== found.network) out.push(`It is ${found.network}, not ${asked[0]}`);
  const bank = question.match(/\b(?:issued by|belongs? to|from|of|with|at)\s+(?:the )?((?:[A-Z][\w&.'-]*\s?){1,5})/)?.[1]?.trim() ?? question.match(/\b(?:an?|the) ((?:[A-Z][\w&.'-]*\s){1,4})(?:routing|iban|aba|bin|card|account|swift|bic|prefix|debit|credit)\b/i)?.[1]?.trim();
  if (bank && found.issuing_bank && !NETWORKS.some(([pattern]) => pattern.test(bank)) && /\b(?:bank|chase|citi|fargo|capital|barclays|hsbc|union|trust|monzo|revolut)\b/i.test(bank) && !same(bank, found.issuing_bank)) out.push(`It belongs to ${found.issuing_bank}, not ${bank}`);
  const kind = question.match(/\b(debit|credit|prepaid)\b(?! or\b)/i)?.[1]?.toLowerCase();
  if (kind && found.card_type && !/\bor\b/.test(question) && kind !== found.card_type && /\bis\b/i.test(question)) out.push(`It is a ${found.card_type} card, not ${kind}`);
  return out;
}

// Two networks issue most of their own cards.
const OWN = { "American Express": "American Express", Discover: "Discover Bank" };
async function card(digits, question, files) {
  const network = networkOf(digits);
  const whole = digits.length >= 12;
  const row = await listed(files, digits).catch(() => null);
  const name = network?.name ?? (row?.brand && row.issuer && !/private label/i.test(row.brand) ? title(row.brand) : null);
  const shown = whole ? `${digits.slice(0, 6)}...${digits.slice(-4)}` : digits;
  const type = /debit|credit|prepaid|charge/.test(row?.type ?? "") ? (/prepaid/i.test(row.level) ? "prepaid" : row.type.match(/debit|credit|prepaid|charge/)[0]) : null;
  const found = { ...base, bin: digits.slice(0, whole ? 6 : 8), network: name, issuing_bank: row?.issuer ? title(row.issuer) : OWN[name] ?? null, issuing_country: row?.country ? place(row.country) : null, card_type: type };
  const who = [found.issuing_bank && `issued by ${found.issuing_bank}`, found.issuing_country && `in ${theCountry(found.issuing_country)}`].filter(Boolean).join(" ");
  const details = `${who ? ` It is listed as ${who}${type ? `, a ${type} card` : ""}${row?.level ? ` (${title(row.level)})` : ""}.` : network ? " The issuer list has no bank for this prefix." : ""}${row?.other ? ` A second list names ${title(row.other)}, so confirm the issuer with the network.` : ""}`;
  const wrong = claims(question, found);
  const lead = wrong.length ? `No. ${wrong.join(". ")}.` : asksWho(question) && found.issuing_bank && name ? `${found.issuing_bank}${found.issuing_country ? ` in ${theCountry(found.issuing_country)}` : ""} issued it, on the ${name} network.` : null;
  if (whole) {
    const passes = luhn(digits);
    const fits = network ? network.lengths.includes(digits.length) : null;
    const valid = passes && fits !== false && Boolean(name);
    const faults = [!passes && `it fails the Luhn check, since the last digit should be ${luhnDigit(digits.slice(0, -1))}`, fits === false && `${name} numbers have ${network.lengths.join(" or ")} digits, not ${digits.length}`, !name && "no card network uses those first digits"].filter(Boolean);
    const date = question.match(/\bexp\w*\D{0,12}(0?[1-9]|1[0-2])\s?\/\s?(?:20)?(\d{2})\b/i);
    const ended = date && Date.now() >= Date.UTC(2000 + Number(date[2]), Number(date[1]), 1);
    const expiry = date ? ` The expiry ${date[1].padStart(2, "0")}/${date[2]} has ${ended ? "passed, so the card can't be used" : "not passed"}.` : "";
    const test = TESTS.has(digits) ? " It is a number that processors publish for testing, so it can't be charged." : "";
    return { ...found, valid, luhn_valid: passes, answer: `${lead ?? (valid && ended ? `No, ${shown} is a well-formed ${name} number, but it has expired.` : valid && TESTS.has(digits) && /\breal\b|\bcharge|\bactive\b|\blive\b|\bgenuine\b/i.test(question) ? `No, ${shown} is a published test number, not a real card.` : valid ? `Yes, ${shown} is a well-formed ${name} number.` : `No, ${shown} is not a valid card number: ${faults.join("; ")}.`)}${lead && !valid ? ` The number isn't valid either: ${faults.join("; ")}.` : ""}${valid ? ` It has ${digits.length} digits and passes the Luhn check.` : ""}${expiry}${details}${test} ${LIMIT} Never send a full card number to a service like this one.` };
  }
  const valid = Boolean(name);
  return { ...found, valid, answer: `${lead ?? (valid && type && /\b(?:debit|credit|prepaid)\b/i.test(question) ? `${type[0].toUpperCase()}${type.slice(1)}. ${shown} is a ${name} prefix.` : valid ? `Yes, ${shown} is a valid ${name} prefix.` : `No, ${shown} is not in any card network's published range.`)}${network ? ` ${name} uses ${network.from === network.to ? network.from : `${network.from} to ${network.to}`}, with ${network.lengths.length > 1 ? `${network.lengths[0]} to ${network.lengths.at(-1)}` : network.lengths[0]} digits.` : ""}${details} A prefix alone can't show whether a card is active.` };
}

// How many characters after the check digits name the bank, where a public list has them.
const BANK_PART = { DE: 8, AT: 5, LU: 3 };

async function iban(text, question) {
  const { country, length, lengthFits, checksum, right } = checkIban(text);
  const where = length ? place(country) : null;
  const valid = Boolean(length && lengthFits && checksum);
  let bank = /^(?:GB|NL|IE)/.test(country) ? LETTERS[text.slice(4, 8)] ?? null : null;
  let bic = null;
  const part = BANK_PART[country];
  if (valid && !bank && part) {
    // Only the bank's part of the number is sent, never the account.
    const local = text.slice(4, 4 + part).padEnd(length - 4, "0");
    const { data } = await fetchJson(`https://openiban.com/validate/${country}${checkIban(`${country}00${local}`).right}${local}?getBIC=true&validateBankCode=true`, { hosts: ["openiban.com"], name: "openIBAN", timeoutMs: 5000 }).catch(() => ({}));
    [bank, bic] = [data?.bankData?.name || null, data?.bankData?.bic || null];
  }
  const faults = [!length && `${country} is not a country that uses IBANs`, length && !lengthFits && `${theCountry(where)} uses ${length} characters and this has ${text.length}`, length && lengthFits && !checksum && `its check digits are ${text.slice(2, 4)} and should be ${right}`].filter(Boolean);
  const found = { ...base, network: "IBAN", issuing_bank: bank, issuing_country: where, valid };
  const wrong = claims(question, { ...found, network: null });
  return { ...found, bic, answer: `${owner(question, bank)}${wrong.length ? `No. ${wrong.join(". ")}. ` : ""}${valid ? `${wrong.length ? "The" : "Yes, the"} IBAN ${text} is valid in form. It has the ${length} characters that ${theCountry(where)} uses, and its check digits are right.${bank ? ` The bank is ${bank}${bic ? ` (${bic})` : ""}.` : ""}` : `No, the IBAN ${text} is not valid: ${faults.join("; ")}.`} ${LIMIT}` };
}

function routing(digits, question) {
  const { checksum, assigned, district, right } = checkRouting(digits);
  const valid = checksum && assigned;
  const bank = valid ? ROUTING[digits] ?? null : null;
  const found = { ...base, network: "ABA routing number", issuing_bank: bank, issuing_country: "United States", valid };
  const wrong = claims(question, { ...found, network: null });
  const faults = [!checksum && `its last digit should be ${right} for the checksum to work`, !assigned && `no Federal Reserve district uses numbers that start with ${digits.slice(0, 2)}`].filter(Boolean);
  return { ...found, answer: `${owner(question, bank)}${wrong.length ? `No. ${wrong.join(". ")}. ` : ""}${valid ? `${wrong.length || owner(question, bank) ? "The" : "Yes, the"} US routing number ${digits} is valid in form: it passes the checksum${district ? ` and falls in the ${district} Federal Reserve district` : ""}.${bank ? ` It belongs to ${bank}.` : " I have no bank name for it, and the Federal Reserve's directory gives one."} Some banks use another number for wires.` : `No, ${digits} is not a valid US routing number: ${faults.join("; ")}.`} ${LIMIT}` };
}

async function swift(code, question = "") {
  const country = place(code.slice(4, 6));
  const real = country !== code.slice(4, 6) && !/unknown/i.test(country);
  const { data } = real ? await fetchJson(`https://api.gleif.org/api/v1/lei-records?filter[bic]=${code.padEnd(11, "X")}&page[size]=1`, { hosts: ["api.gleif.org"], name: "GLEIF", timeoutMs: 6000, headers: { accept: "application/vnd.api+json" } }).catch(() => ({})) : {};
  const bank = data?.data?.[0]?.attributes?.entity?.legalName?.name ?? LETTERS[code.slice(0, 4)] ?? null;
  return { ...base, network: "SWIFT", issuing_bank: bank, issuing_country: real ? country : null, valid: real, bic: code, answer: `${owner(question, bank && title(bank))}${real ? `${owner(question, bank) ? "" : "Yes, "}${code} has the form of a SWIFT code (BIC): bank ${code.slice(0, 4)}, country ${country}, place ${code.slice(6, 8)}, ${code.length === 11 && !code.endsWith("XXX") ? `branch ${code.slice(8)}` : "head office"}.${bank ? ` It belongs to ${title(bank)}.` : " The public register of legal entities has no bank for it, so confirm it with the bank."}` : `No, ${code} is not a valid SWIFT code: ${code.slice(4, 6)} is not a country.`} ${LIMIT}` };
}

export async function checkPayment({ bin, question = "" }, files) {
  const whole = question && !question.includes(bin) ? `${bin}\n${question}` : question || bin;
  const text = whole.replace(/(?<=\d)[\s-](?=\d)/g, (gap, at) => (/\n/.test(gap) ? gap : /\d{3,4}$/.test(whole.slice(Math.max(0, at - 4), at)) || /\b\d{2}$/.test(whole.slice(Math.max(0, at - 3), at)) ? "" : gap));
  const upper = whole.toUpperCase();
  const given = upper.match(/\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]{4}){2,7}(?:[ -]?[A-Z0-9]{1,3})?\b/);
  const account = given?.[0].replace(/[ -]/g, "");
  if (account && (ibanLength(account.slice(0, 2)) || /\biban\b/i.test(whole)) && account.length >= 14) return iban(ibanLength(account.slice(0, 2)) && account.length > ibanLength(account.slice(0, 2)) && / /.test(given[0]) ? account.slice(0, ibanLength(account.slice(0, 2))) : account, question);
  const missing = text.match(/\bcheck digit\b[^\d]{0,60}(\d{7,18})\b|\b(\d{7,18})\b[^.?]{0,40}\bcheck digit\b/i);
  if (missing && /\b(?:what|which|find|compute|calculate|complete)/i.test(whole) && !/\bvalid\b/i.test(whole)) { const digits = missing[1] ?? missing[2]; const last = luhnDigit(digits); return { ...base, valid: null, check_digit: last, answer: `The Luhn check digit for ${digits} is ${last}, which makes ${digits}${last}. The digits then add up to a multiple of 10 once every second one is doubled.` }; }
  const digits = [...text.matchAll(/(?<![\d.,$€£])\d{6,19}(?![\d]|[.,]\d)/g)].map(([one]) => one);
  // Two numbers of different kinds in one question are answered one after the other.
  const nine = digits.find((one) => one.length === 9);
  const cardLike = digits.find((one) => (one.length >= 12 || (one.length <= 8 && one.length >= 6)) && one !== nine);
  if (/\bnuban\b|\bnigeria\w*\b/i.test(whole) || NIGERIAN.some(([pattern]) => pattern.test(whole) && digits.some((one) => one.length === 10))) {
    const number = digits.find((one) => one.length === 10);
    const bank = NIGERIAN.find(([pattern]) => pattern.test(whole))?.[1] ?? whole.match(/\bcode\D{0,6}(\d{3})\b/i)?.[1];
    if (number && bank) { const { valid, right } = checkNuban(number, bank); const name = NIGERIA[bank] ?? `bank code ${bank}`; return { ...base, network: "NUBAN", issuing_bank: valid ? name : null, issuing_country: "Nigeria", valid, answer: `${valid ? `Yes, ${number} is a well-formed account number for ${name}` : `No, ${number} doesn't fit ${name}`}: the check digit worked out with code ${bank} is ${right}${valid ? "" : `, and the number ends in ${number[9]}`}. ${LIMIT}` }; }
    if (number) { const fits = Object.entries(NIGERIA).filter(([code]) => checkNuban(number, code).valid).map(([, name]) => name); return { ...base, network: "NUBAN", issuing_country: "Nigeria", valid: fits.length > 0, answer: `${number} has the ten digits of a Nigerian account number. Its check digit fits ${fits.length ? fits.join(", ") : "none of the main banks"}, so name the bank to confirm it. ${LIMIT}` }; }
  }
  const ifsc = upper.match(/\b([A-Z]{4})0([A-Z0-9]{6})\b/);
  if (ifsc && /\bifsc\b|\bindia\b/i.test(whole)) { const bank = LETTERS[ifsc[1]] ?? null; return { ...base, network: "IFSC", issuing_bank: bank, issuing_country: "India", valid: true, answer: `Yes, ${ifsc[0]} has the form of an Indian IFSC: bank ${ifsc[1]}${bank ? `, ${bank}` : ""}, a zero, and branch ${ifsc[2]}. ${LIMIT}` }; }
  const sort = whole.match(/\b(\d{2})-(\d{2})-(\d{2})\b/) ?? (/\bsort code\b/i.test(whole) ? whole.match(/\b(\d{2})[ -]?(\d{2})[ -]?(\d{2})\b/) : null);
  if (sort && /\bsort\b|\buk\b|\bbritish\b/i.test(whole)) { const code = sort.slice(1).join(""); const bank = SORT.find(([start]) => code.startsWith(start))?.[1] ?? null; return { ...base, network: "UK sort code", issuing_bank: bank, issuing_country: "United Kingdom", valid: true, answer: `${owner(question, bank)}${owner(question, bank) ? "" : "Yes, "}${sort.slice(1).join("-")} has the form of a British sort code.${bank ? ` Codes in that range belong to ${bank}.` : ""} ${LIMIT}` }; }
  const transit = whole.match(/\b(\d{5})-(\d{3})\b/);
  if (transit && /\bcanad\w*|\btransit\b|\binstitution\b/i.test(whole)) { const bank = CANADA[transit[2]] ?? null; return { ...base, network: "Canadian routing number", issuing_bank: bank, issuing_country: "Canada", valid: true, answer: `${owner(question, bank)}${owner(question, bank) ? "" : "Yes, "}${transit[0]} has the Canadian form: branch ${transit[1]} at institution ${transit[2]}${bank ? `, ${bank}` : ""}. For electronic payments it is written 0${transit[2]}${transit[1]}. ${LIMIT}` }; }
  const parts = [];
  if (cardLike) parts.push(await card(cardLike, nine ? "" : question || bin, files));
  if (nine && (!cardLike || /\brouting\b|\baba\b|\bach\b|\brtn\b/i.test(whole))) parts.push(routing(nine, cardLike ? "" : question || bin));
  if (parts.length === 2) return { ...parts[0], valid: parts[0].valid && parts[1].valid, routing_valid: parts[1].valid, routing_bank: parts[1].issuing_bank, answer: `${parts[0].answer} ${parts[1].answer.replace(LIMIT, "").trim()}` };
  if (parts.length) return parts[0];
  const bic = upper.match(/\b[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?\b/g)?.find((one) => /\b(?:swift|bic)\b/i.test(whole) ? !/^(?:SWIFTCOD|ROUTING|NUMBER)/.test(one) && place(one.slice(4, 6)) !== one.slice(4, 6) : bin.trim().toUpperCase() === one);
  if (bic) return swift(bic, question || bin);
  const ten = digits.find((one) => one.length === 10 || one.length === 11);
  if (ten) return { ...base, valid: null, answer: `${ten} has ${ten.length} digits, which is neither a card number nor a US routing number. It could be an account number, and those have no public check without the bank's name or code. Send the bank, the country, or the routing number, IBAN or card prefix that goes with it.` };
  const known = paymentAdvice(whole);
  if (known) return { answer: known };
  const short = /\bend(?:s|ing|ed)?\b|\blast (?:four|4)\b/i.test(whole) ? null : whole.match(/(?<![\dA-Z])[2-6]\d{3,4}(?!\d)/)?.[0];
  if (short) { const network = networkOf(short); return { ...base, network: network?.name ?? null, valid: null, answer: `${short} is too short to name an issuer, which takes the first six to eight digits.${network ? ` Numbers that start like that are normally ${network.name}.` : ""}` }; }
  throw badInput("Send the first six to eight digits of the card, or an IBAN, a SWIFT code or a US routing number.");
}
