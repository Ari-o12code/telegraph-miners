import { countryName, findCountry } from "../../lib/countries.js";
import { lookUpCompany } from "../company/registry.js";

// The countries a legal form belongs to, most likely first.
const FORMS = [
  [/\b[bn]\.? ?v\.?$/i, ["NL", "BE"]], [/\bgmbh$|\bug$/i, ["DE", "AT", "CH"]], [/\boyj?$/i, ["FI"]], [/\basa?$/i, ["NO", "DK"]], [/\baps$/i, ["DK"]], [/\bab$/i, ["SE"]],
  [/\bs\.? ?p\.? ?a\.?$|\bs\.? ?r\.? ?l\.?$/i, ["IT"]], [/\bs\.? ?a\.? ?s\.?u?$|\bsarl$/i, ["FR"]], [/\bs\.? ?l\.?u?$/i, ["ES"]], [/\bs\.? ?r\.? ?o\.?$/i, ["CZ", "SK"]], [/\bz ?o\.? ?o\.?$/i, ["PL"]], [/\bk\.? ?k\.?$/i, ["JP"]],
  [/\bpty\.? ltd\.?$/i, ["AU", "ZA"]], [/\bpvt\.? ltd\.?$|\bprivate limited$/i, ["IN"]], [/\b(?:ltd|limited|plc|llp)\.?$/i, ["GB", "IE"]], [/\b(?:inc|llc|corp|corporation|incorporated)\.?$/i, ["US"]],
];

// A country named after the company, as in "Acme B.V., NL" or "Acme in the Netherlands".
export function countriesFor(name, text) {
  const after = text.slice(Math.max(0, text.toLowerCase().lastIndexOf(name.toLowerCase())) + name.length).replace(/[?!.]+\s*$/, "");
  const said = [...after.matchAll(/(?:,|\(|\bin|\bof|\bfrom)\s*(?:the\s+)?([A-Za-z][A-Za-z .'-]{1,40})/g)].map(([, place]) => findCountry(place.replace(/\)$/, "").trim())).find(Boolean);
  return said ? [said] : FORMS.find(([form]) => form.test(name.trim()))?.[1] ?? [];
}

const placed = (code) => `${/^(?:NL|GB|US|AE|PH|CZ|BS|MV)$/.test(code) ? "the " : ""}${countryName(code)}`;

// Small private companies are in no encyclopedia, but often in a register.
export async function fromRegister(name, company, question) {
  if (!name || !/\s/.test(name.trim())) return null;
  const places = [...new Set([...countriesFor(name, company), ...(question ? countriesFor(name, question) : [])])].slice(0, 3);
  for (const place of places) {
    const one = await lookUpCompany({ company: name, jurisdiction: countryName(place) }).catch(() => null);
    if (!one || one.in_asked_jurisdiction === false) continue;
    const known = [
      `Status: ${one.active === null ? "not stated" : one.active ? "active" : "not active"}`, one.registered_address && `Registered office: ${one.registered_address}`, one.incorporated && `Founded: ${one.incorporated}`,
      one.registration_id && `Registration number: ${one.registration_id}`, one.lei && `LEI: ${one.lei}`,
    ].filter(Boolean);
    return {
      company: one.legal_name, domain: null, employee_count: null, employees_as_of: null, industry: null, headquarters: one.registered_address ?? null, founded: Number(one.incorporated?.slice(0, 4)) || null, chief_executive: null, parent: null,
      description: `company registered in ${placed(place)}`, source: one.source,
      answer: `${one.legal_name} is a company registered in ${placed(place)}. ${known.join(". ")}. From ${one.source}. I found no employee count or industry for it.`,
    };
  }
  return null;
}
