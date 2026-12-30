// Structure rules for card, bank and routing numbers. Every check here is arithmetic, with no lookup.
export function luhn(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let value = Number(digits.at(-1 - i));
    if (i % 2 === 1) { value *= 2; if (value > 9) value -= 9; }
    sum += value;
  }
  return sum % 10 === 0;
}
export const luhnDigit = (digits) => [...Array(10).keys()].find((last) => luhn(`${digits}${last}`));

// Published issuer ranges by the first digits: name, from, to (six digits each), and the lengths in use.
const RANGES = [
  ["American Express", 340000, 349999, [15]], ["American Express", 370000, 379999, [15]],
  ["Verve", 506099, 506198, [16, 18, 19]], ["Verve", 507865, 507964, [16, 18, 19]], ["Verve", 650002, 650027, [16, 18, 19]],
  ["Mir", 220000, 220499, [16, 17, 18, 19]], ["Mastercard", 222100, 272099, [16]], ["Mastercard", 510000, 559999, [16]],
  ["JCB", 352800, 358999, [16, 17, 18, 19]], ["Diners Club", 300000, 305999, [14, 16, 19]], ["Diners Club", 309500, 309599, [14, 16, 19]], ["Diners Club", 360000, 369999, [14, 16, 19]], ["Diners Club", 380000, 399999, [14, 16, 19]],
  ["RuPay", 508500, 508999, [16]], ["RuPay", 606985, 607984, [16]], ["RuPay", 608001, 608500, [16]], ["RuPay", 652150, 653149, [16]], ["RuPay", 817200, 819899, [16]],
  ["Elo", 636368, 636368, [16]], ["Elo", 438935, 438935, [16]], ["Elo", 504175, 504175, [16]], ["Elo", 451416, 451416, [16]], ["Elo", 636297, 636297, [16]], ["Hipercard", 606282, 606282, [16, 19]],
  ["Troy", 979200, 979289, [16]], ["Dankort", 501900, 501999, [16]],
  ["Discover", 601100, 601199, [16, 17, 18, 19]], ["Discover", 644000, 659999, [16, 17, 18, 19]], ["UnionPay", 620000, 629999, [16, 17, 18, 19]], ["UnionPay", 810000, 817199, [16, 17, 18, 19]],
  ["Maestro", 500000, 509999, [12, 13, 14, 15, 16, 17, 18, 19]], ["Maestro", 560000, 589999, [12, 13, 14, 15, 16, 17, 18, 19]], ["Maestro", 600000, 699999, [12, 13, 14, 15, 16, 17, 18, 19]],
  ["Visa", 400000, 499999, [13, 16, 19]], ["UATP", 100000, 199999, [15]],
];
export function networkOf(digits) {
  const six = Number(digits.slice(0, 6).padEnd(6, "0"));
  const [name, from, to, lengths] = RANGES.find(([, first, last]) => six >= first && six <= last) ?? [];
  return name ? { name, from, to, lengths } : null;
}
export const NETWORKS = [[/\bamerican express\b|\bamex\b/i, "American Express"], [/\bmaster ?card\b/i, "Mastercard"], [/\bvisa\b/i, "Visa"], [/\bdiscover\b/i, "Discover"], [/\bdiners\b/i, "Diners Club"], [/\bjcb\b/i, "JCB"], [/\bunion ?pay\b/i, "UnionPay"], [/\bverve\b/i, "Verve"], [/\bmaestro\b/i, "Maestro"], [/\brupay\b/i, "RuPay"], [/\bmir\b/i, "Mir"], [/\belo\b/i, "Elo"], [/\btroy\b/i, "Troy"]];

const IBAN = Object.fromEntries("AD24 AE23 AL28 AT20 AZ28 BA20 BE16 BG22 BH22 BI27 BR29 BY28 CH21 CR22 CY28 CZ24 DE22 DJ27 DK18 DO28 EE20 EG29 ES24 FI18 FK18 FO18 FR27 GB22 GE22 GI23 GL18 GR27 GT28 HN28 HR21 HU28 IE22 IL23 IQ23 IS26 IT27 JO30 KW30 KZ20 LB28 LC32 LI21 LT20 LU20 LV21 LY25 MC27 MD24 ME22 MK19 MN20 MR27 MT31 MU30 NI28 NL18 NO15 OM23 PK24 PL28 PS29 PT25 QA29 RO24 RS22 RU33 SA24 SC31 SD18 SE24 SI19 SK24 SM27 SO23 ST25 SV28 TL23 TN24 TR26 UA29 VA22 VG24 XK20 YE30".split(" ").map((one) => [one.slice(0, 2), Number(one.slice(2))]));
export const ibanLength = (country) => IBAN[country] ?? null;
const mod97 = (text) => [...text].reduce((rest, char) => Number(`${rest}${/\d/.test(char) ? char : char.charCodeAt(0) - 55}`) % 97, 0);
export function checkIban(iban) {
  const country = iban.slice(0, 2);
  const length = IBAN[country];
  const right = String(98 - mod97(`${iban.slice(4)}${country}00`)).padStart(2, "0");
  return { country, length: length ?? null, lengthFits: iban.length === length, checksum: mod97(`${iban.slice(4)}${iban.slice(0, 4)}`) === 1, right };
}

const DISTRICTS = ["", "Boston", "New York", "Philadelphia", "Cleveland", "Richmond", "Atlanta", "Chicago", "St. Louis", "Minneapolis", "Kansas City", "Dallas", "San Francisco"];
export function checkRouting(digits) {
  const [a, b, c, d, e, f, g, h, i] = [...digits].map(Number);
  const sum = 3 * (a + d + g) + 7 * (b + e + h) + (c + f + i);
  const first = Number(digits.slice(0, 2));
  const district = first <= 12 ? first : first >= 21 && first <= 32 ? first - 20 : first >= 61 && first <= 72 ? first - 60 : 0;
  const right = (10 - ((3 * (a + d + g) + 7 * (b + e + h) + (c + f)) % 10)) % 10;
  return { checksum: sum % 10 === 0 && sum > 0, assigned: district > 0 || first === 80 || first === 0, district: DISTRICTS[district] || null, right };
}

// Nigeria's ten-digit account number: nine digits, then a check digit worked out with the bank's three-digit code.
export function checkNuban(account, bank) {
  const weights = [3, 7, 3, 3, 7, 3, 3, 7, 3, 3, 7, 3];
  const sum = [...`${bank}${account.slice(0, 9)}`].reduce((total, digit, i) => total + Number(digit) * weights[i], 0);
  const right = (10 - (sum % 10)) % 10;
  return { valid: right === Number(account[9]), right };
}
