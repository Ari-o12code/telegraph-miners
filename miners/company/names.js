import { plain } from "../../lib/countries.js";

// Legal forms people drop or shorten. Longer ones first.
const FORMS = [
  ["public limited company", "plc"], ["limited liability company", "llc"], ["limited liability partnership", "llp"], ["aktiengesellschaft", "ag"], ["gesellschaft mit beschrankter haftung", "gmbh"], ["societas europaea", "se"],
  ["societe anonyme", "sa"], ["naamloze vennootschap", "nv"], ["besloten vennootschap", "bv"], ["aktiebolag", "ab"], ["private limited", "pvt ltd"], ["limited", "ltd"], ["incorporated", "inc"], ["corporation", "corp"], ["company", "co"], ["osakeyhtio", "oy"], ["julkinen osakeyhtio", "oyj"], ["aksjeselskap", "as"], ["allmennaksjeselskap", "asa"], ["societe par actions simplifiee", "sas"], ["societe a responsabilite limitee", "sarl"], ["akciova spolecnost", "as"],
];
export const FORM_WORDS = new Set(["plc", "llc", "llp", "ag", "gmbh", "se", "sa", "nv", "bv", "ab", "pvt", "ltd", "inc", "corp", "co", "spa", "srl", "sarl", "sas", "oyj", "oy", "asa", "as", "kg", "kgaa", "lp", "pte", "pty", "bhd", "tbk", "pjsc", "ojsc", "jsc", "kk", "sro"]);

export function normalName(text) {
  let name = ` ${plain(text.replace(/&/g, " and ")).replace(/\b(?:[a-z]\.)+[a-z]\b\.?/g, (dotted) => dotted.replaceAll(".", "")).replace(/'/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  name = name.replaceAll(" s a ", " sa ").replaceAll(" a s ", " as ").replaceAll(" s r o ", " sro ").replaceAll(" a s ", " as ");
  for (const [long, short] of FORMS) name = name.replaceAll(` ${long} `, ` ${short} `);
  return name.trim();
}

export function withoutForm(name) {
  const words = name.split(" ");
  while (words.length > 1 && FORM_WORDS.has(words.at(-1))) words.pop();
  return words.join(" ");
}

// The same name with its legal form written the other way: "X AG" as "X Aktiengesellschaft".
export function otherForm(text) {
  const name = plain(text).replace(/[.,]+(?=\s|$)/g, "");
  for (const [long, short] of FORMS) {
    if (name.endsWith(` ${long}`)) return `${name.slice(0, -long.length)}${short}`;
    if (name.endsWith(` ${short}`)) return `${name.slice(0, -short.length)}${long}`;
  }
  return null;
}
