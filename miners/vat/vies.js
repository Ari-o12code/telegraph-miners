import { badInput, notCovered, unavailable } from "../../lib/errors.js";
import { countryName, findCountry } from "../../lib/countries.js";
import { fetchJson, whenFree } from "../../lib/upstream.js";

const HOST = "ec.europa.eu";
// Each country's published number format, after the two-letter prefix.
const FORMATS = {
  AT: /^U\d{8}$/, BE: /^[01]\d{9}$/, BG: /^\d{9,10}$/, CY: /^\d{8}[A-Z]$/, CZ: /^\d{8,10}$/, DE: /^\d{9}$/, DK: /^\d{8}$/, EE: /^\d{9}$/, EL: /^\d{9}$/, ES: /^[A-Z0-9]\d{7}[A-Z0-9]$/,
  FI: /^\d{8}$/, FR: /^[A-HJ-NP-Z0-9]{2}\d{9}$/, HR: /^\d{11}$/, HU: /^\d{8}$/, IE: /^(?:\d{7}[A-Z]{1,2}|\d[A-Z+*]\d{5}[A-Z])$/, IT: /^\d{11}$/, LT: /^(?:\d{9}|\d{12})$/, LU: /^\d{8}$/, LV: /^\d{11}$/,
  MT: /^\d{8}$/, NL: /^\d{9}B\d{2}$/, PL: /^\d{10}$/, PT: /^\d{9}$/, RO: /^\d{2,10}$/, SE: /^\d{12}$/, SI: /^\d{8}$/, SK: /^\d{10}$/, XI: /^(?:\d{9}|\d{12}|GD\d{3}|HA\d{3})$/,
};
const place = (code) => (code === "XI" ? "Northern Ireland" : countryName(code === "EL" ? "GR" : code));

export function parseVat(text) {
  const joined = text.toUpperCase().replace(/^(?:VAT|TVA|IVA|BTW|UST-?IDNR|MWST)?\s*(?:REG(?:ISTRATION)?)?\s*(?:ID|NO|NUMBER|NR)?\.?\s*[:#]?\s*(?=[A-Z0-9])/, "").replace(/[\s.\-/]/g, "");
  let code = joined.slice(0, 2);
  if (code === "GR") code = "EL";
  if (Object.hasOwn(FORMATS, code) && (FORMATS[code].test(joined.slice(2)) || !/\s\S*\s\S*\s\S*\s/.test(text))) return { code, number: joined.slice(2) };
  // In a sentence, take the one number that fits its country's format.
  for (const [, prefix, rest] of text.toUpperCase().matchAll(/\b(?=([A-Z]{2})[\s.-]?([A-Z0-9+*][A-Z0-9+*.\- ]{1,18}))/g)) {
    const inside = prefix === "GR" ? "EL" : prefix;
    const parts = rest.split(/\s+/);
    for (let size = parts.length; size > 0; size -= 1) {
      const number = parts.slice(0, size).join("").replace(/[.-]/g, "");
      if (Object.hasOwn(FORMATS, inside) && /\d/.test(number) && FORMATS[inside].test(number)) return { code: inside, number };
    }
  }
  if (!/^[A-Z]{2}/.test(joined)) {
    const fits = Object.keys(FORMATS).filter((name) => FORMATS[name].test(joined));
    if (fits.length === 1) return { code: fits[0], number: joined };
  }
  if (/^[A-Z]{2}/.test(joined) && findCountry(joined.slice(0, 2))) throw notCovered(`I check EU and Northern Ireland VAT numbers, not ones from ${countryName(findCountry(joined.slice(0, 2)))}.`);
  throw badInput("Start the VAT number with its country code, for example IE6388047V.");
}

const FORM = /\b(?:GMBH|AG|SE|SA|SAS|SARL|SRL|SPA|NV|BV|AB|OY|OYJ|A\/?S|LTD|LIMITED|PLC|DAC|UC|LLC|INC|KG|SP ZOO|SP Z OO|SPOLKA AKCYJNA|AS|SRO|KFT|ZRT|NYRT|OOD|EOOD|LDA|CORPORATION|CORP|COMPANY|CO)\b/g;
const words = (text) => text.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/Ł/g, "L").replace(/&/g, " ").replace(/\./g, "").replace(/[^\p{L}\p{N}/]+/gu, " ").replace(FORM, " ").split(/\s+/).filter(Boolean);

// True or false when both names can be compared, null when they can't.
export function sameName(asked, registered) {
  if (!registered) return null;
  const [mine, theirs] = [words(asked), words(registered)];
  if (mine.length === 0 || theirs.length === 0 || /[^\p{Script=Latin}\p{N}/]/u.test(theirs.join(""))) return null;
  return mine.every((word) => theirs.includes(word)) || theirs.every((word) => mine.includes(word));
}

const shown = (text) => (typeof text === "string" && !/^[-\s]*$/.test(text) ? text.replace(/\s*\n\s*/g, ", ").replace(/^[.,\s]+/, "").replace(/\s+/g, " ").trim() : null);

async function askVies(code, number) {
  const { data } = await fetchJson(`https://${HOST}/taxation_customs/vies/rest-api/ms/${code}/vat/${number}`, { name: "The EU VAT service", hosts: [HOST], headers: { accept: "application/json" }, timeoutMs: 15_000, maxBytes: 20_000 });
  // Only a clear verdict counts. The other codes mean the country's own register didn't answer.
  const verdict = { VALID: true, INVALID: false, INVALID_INPUT: false }[data?.userError];
  if (verdict === undefined || data.isValid !== verdict) throw unavailable(`${place(code)}'s VAT register is not answering right now, so I can't tell. Try again shortly.`);
  return { data, verdict };
}

export async function checkVat({ vendor, vat_number }) {
  const { code, number } = parseVat(vat_number);
  const full = `${code}${number}`;
  const result = { vendor, vat_number: full, country: place(code) };
  if (!FORMATS[code].test(number)) {
    return { ...result, valid: false, registered_name: null, registered_address: null, name_matches: null, source: "number format", checked_at: new Date().toISOString(), answer: `No. ${full.slice(0, 24)} is not a valid ${place(code)} VAT number: it doesn't have that country's format.` };
  }
  const { data, verdict } = await whenFree(() => askVies(code, number), [1500, 4000, 10_000]);
  const name = verdict ? shown(data.name) : null;
  const matches = verdict ? sameName(vendor, name) : null;
  const holder = !verdict ? "" : name === null ? ` ${place(code)} doesn't share the holder's name.` : ` It is registered to ${name}.`;
  const plain = `${verdict ? "Yes" : "No"}. ${full} is ${verdict ? "" : "not "}a valid VAT number in ${place(code)}, from the EU's VIES service.${holder}`;
  return {
    ...result, valid: verdict, registered_name: name, registered_address: verdict ? shown(data.address) : null, name_matches: matches, source: "EU VIES", checked_at: new Date().toISOString(),
    // A valid number held by another firm is no yes for this vendor.
    answer: matches === false ? `${full} is a valid VAT number in ${place(code)}, but it is registered to ${name}, which doesn't look like ${vendor.slice(0, 80)}, from the EU's VIES service.` : plain,
  };
}
