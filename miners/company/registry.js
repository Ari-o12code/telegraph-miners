import { PublicError, badInput, notCovered, notFound, unavailable } from "../../lib/errors.js";
import { countryName, findCountry, plain } from "../../lib/countries.js";
import { fetchJson, whenFree } from "../../lib/upstream.js";
import { FORM_WORDS, normalName, otherForm, withoutForm } from "./names.js";
import { REGISTERS, searchNational } from "./national.js";

const HOST = "api.gleif.org";
const PAGE = 50;
const LEI = /^[A-Z0-9]{18}\d{2}$/;
const STATES = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL",
  indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO", montana: "MT",
  nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR",
  pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT", virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
};
export function parseJurisdiction(text) {
  const cut = text.trim().replace(/^(?:the )?(?:state of|commonwealth of)\s+/i, "");
  const code = cut.match(/^US[-_ ]([A-Z]{2})$/i)?.[1]?.toUpperCase();
  if (code && Object.values(STATES).includes(code)) return { country: "US", region: `US-${code}`, name: `US-${code}` };
  const [first, ...rest] = cut.split(/\s*,\s*/);
  const state = Object.hasOwn(STATES, plain(first)) ? STATES[plain(first)] : null;
  const statesRest = rest.length === 0 || findCountry(rest.join(", ")) === "US";
  // Georgia is a country and a state. Alone, it means the country.
  if (state && statesRest && (plain(first) !== "georgia" || rest.length > 0)) return { country: "US", region: `US-${state}`, name: first };
  const country = findCountry(cut);
  if (!country) throw badInput(`I don't recognise "${text.slice(0, 60)}" as a country or US state.`);
  return { country, region: null, name: countryName(country) };
}

const inPlace = ({ country, region }, entity) => {
  const place = entity.jurisdiction ?? entity.legalAddress?.country ?? "";
  if (region) return place === region;
  return place === country || place.startsWith(`${country}-`);
};

const ask = async (path) => {
  const { data } = await whenFree(() => fetchJson(`https://${HOST}/api/v1/${path}`, { name: "GLEIF", hosts: [HOST], headers: { accept: "application/vnd.api+json" } }), [1000, 3000]);
  return data;
};

const readRecord = (record) => {
  const { lei, entity, registration } = record?.attributes ?? {};
  if (!LEI.test(lei ?? "") || typeof entity?.legalName?.name !== "string") throw unavailable("GLEIF's answer has changed, so I can't read it safely.");
  return { lei, entity, registration };
};

async function search(filters) {
  const query = new URLSearchParams({ ...filters, "page[size]": String(PAGE) });
  const data = await ask(`lei-records?${query}`);
  if (!Array.isArray(data?.data)) throw unavailable("GLEIF's answer has changed, so I can't read it safely.");
  return data.data.map(readRecord);
}

// Choose the record whose name is the one asked for. Never take a near match.
export function choose(records, asked) {
  const wanted = normalName(asked);
  const named = ({ entity }) => [entity.legalName.name, ...(entity.otherNames ?? []).map(({ name }) => name), ...(entity.transliteratedOtherNames ?? []).map(({ name }) => name)].map(normalName);
  const legal = records.filter(({ entity }) => normalName(entity.legalName.name) === wanted);
  const other = records.filter((record) => named(record).includes(wanted));
  const loose = records.filter(({ entity }) => withoutForm(normalName(entity.legalName.name)) === withoutForm(wanted) && (wanted === withoutForm(wanted)));
  for (const group of [legal, loose, other]) {
    if (group.length === 1) return group[0];
    if (group.length === 0) continue;
    const kept = group.filter(({ entity, registration }) => entity.status === "ACTIVE" && registration?.status === "ISSUED");
    if (kept.length === 1) return kept[0];
    const some = group.slice(0, 3).map(({ entity, lei }) => `${entity.legalName.name} (${lei})`).join("; ");
    throw notCovered(`More than one company fits that name: ${some}. Send its LEI or registration number.`);
  }
  return null;
}

const address = (at) => [...(at?.addressLines ?? []), at?.city, at?.postalCode, at?.country].filter(Boolean).join(", ");
const day = (value) => (/^\d{4}-\d{2}-\d{2}/.test(value ?? "") ? value.slice(0, 10) : null);
// Founding dates are local midnights written in UTC, so take the nearest day.
const COUNTRIES = new Intl.DisplayNames(["en"], { type: "region" });
// "US-DE" is Delaware, so a part of a country keeps its code.
const placeName = (code) => { try { return code ? `${/^(?:NL|US|GB|AE|PH|BS|GM|MV|KY|VG|MH)/.test(code) ? "the " : ""}${COUNTRIES.of(code.slice(0, 2))}${code.length > 2 ? ` (${code})` : ""}` : "its"; } catch { return code; } };
const localDay = (value) => (Number.isNaN(Date.parse(value ?? "")) ? null : new Date(Date.parse(value) + 12 * 3_600_000 - 1).toISOString().slice(0, 10));

function describe({ lei, entity, registration }) {
  const events = (entity.eventGroups ?? []).flatMap(({ events: found }) => found ?? []);
  // A company stays on the register while it is being wound up.
  const winding = events.find(({ type, status }) => status === "IN_PROGRESS" && /DISSOLUTION|LIQUIDATION|INSOLVENCY/.test(type));
  const active = winding && entity.status === "ACTIVE" ? false : { ACTIVE: true, INACTIVE: false }[entity.status] ?? null;
  // A lapsed record says what was true when it was last confirmed.
  const stale = active && registration?.status === "LAPSED" ? day(registration.nextRenewalDate) : null;
  const name = entity.legalName.name;
  const ended = events.find(({ type, status }) => status === "COMPLETED" && /DISSOLUTION|LIQUIDATION|INSOLVENCY|MERGER/.test(type));
  const why = winding ? `${winding.type.toLowerCase().replaceAll("_", " ")} in progress` : active === false ? ended?.type?.toLowerCase().replaceAll("_", " ") ?? entity.expiration?.reason?.toLowerCase().replaceAll("_", " ") : null;
  const lead = active === null ? "Can't tell" : stale ? "Listed as active, but not confirmed lately" : active ? "Yes" : "No";
  const id = entity.registeredAs ? `registration number ${entity.registeredAs}, ` : "";
  const place = entity.jurisdiction ?? entity.legalAddress?.country ?? null;
  return {
    active,
    legal_name: name,
    registration_id: entity.registeredAs ?? lei,
    lei,
    jurisdiction: place,
    registered_address: address(entity.legalAddress),
    incorporated: localDay(entity.creationDate),
    lei_status: registration?.status ?? null,
    confirmed: !stale,
    record_updated: day(registration?.lastUpdateDate),
    source: "GLEIF",
    answer: `${lead}. ${name} is ${active === null ? "listed without a status" : active ? "active" : `not active${why ? ` (${why})` : ""}`} on the register of ${placeName(place)} (${id}LEI ${lei})${address(entity.legalAddress) ? `, with its registered office at ${address(entity.legalAddress)}` : ""}.${localDay(entity.creationDate) ? ` GLEIF gives its founding date as ${localDay(entity.creationDate)}.` : ""}${registration?.status ? ` The status of its LEI registration is ${registration.status.toLowerCase().replaceAll("_", " ")}.` : ""} From GLEIF, last updated ${day(registration?.lastUpdateDate) ?? "on an unstated date"}.${stale ? ` The company's record was due for renewal on ${stale} and has lapsed, so check the national register before you rely on it.` : ""}`,
  };
}

function describeNational({ id, idName, name, active, why, address: at, incorporated, source }, country) {
  const lead = active === null ? "Can't tell" : active ? "Yes" : "No";
  const state = active === null ? "listed without a status" : active ? `active${why ? `, though ${why}` : ""}` : `not active${why ? ` (${why})` : ""}`;
  return {
    active, legal_name: name, registration_id: id, lei: null, jurisdiction: country, registered_address: at, incorporated, lei_status: null, record_updated: null, source,
    answer: `${lead}. ${name} is ${state} in ${countryName(country)}'s register (${idName} ${id})${at ? `, with its registered office at ${at}` : ""}.${incorporated ? ` It was formed on ${incorporated}.` : ""} From ${source}.`,
  };
}

// The country's own register first where it is open, then the global index.
export async function lookUpCompany({ company, jurisdiction }) {
  const place = parseJurisdiction(jurisdiction);
  const asked = trimId(company);
  if (!Object.hasOwn(REGISTERS, place.country) || LEI.test(asked.toUpperCase())) return lookUpLei({ company, place, asked });
  let down = null;
  const own = await searchNational(place.country, asked).catch((error) => {
    if (!(error instanceof PublicError)) throw error;
    down = error;
    return null;
  });
  if (own) return describeNational(own, place.country);
  try {
    return await lookUpLei({ company, place, asked });
  } catch (error) {
    // With the national register down, a miss in the global index proves nothing.
    if (error.status === 404 && down) throw down;
    if (error.status === 404) throw notFound(`Neither ${REGISTERS[place.country].name} nor GLEIF has one clear record of ${company.slice(0, 80)} in ${place.name}. Try its registration number.`);
    throw error;
  }
}

const trimId = (text) => text.replace(/^(?:company|registration)?\s*(?:number|no\.?|lei)\s*[:#]?\s+(?=[A-Z0-9-]+$)/i, "").trim();

async function lookUpLei({ company, place, asked }) {
  const missing = () => notFound(`GLEIF has no record of ${company.slice(0, 80)} in ${place.name}. It lists only companies that hold an LEI, so this doesn't show that the company is unregistered.`);

  if (LEI.test(asked.toUpperCase())) {
    const data = await ask(`lei-records/${asked.toUpperCase()}`);
    if (!data?.data) throw missing();
    const record = readRecord(data.data);
    if (!inPlace(place, record.entity)) throw notFound(`That LEI belongs to ${record.entity.legalName.name}, which is registered in ${record.entity.jurisdiction}, not ${place.name}.`);
    return describe(record);
  }
  if (/^(?=.*\d)[A-Z0-9][A-Z0-9 ./-]{3,24}$/i.test(asked) && (asked.match(/\d/g)?.length ?? 0) >= 4) {
    const found = (await search({ "filter[entity.registeredAs]": asked })).filter(({ entity }) => inPlace(place, entity));
    if (found.length === 1) return describe(found[0]);
    if (found.length > 1) throw notCovered("More than one record has that registration number. Send the company's LEI.");
  }
  // The legal name first, then its form written the other way, then every name on the record, then the name without its form.
  const swapped = otherForm(asked);
  const bare = normalName(asked).split(" ").filter((word) => !FORM_WORDS.has(word)).join(" ");
  let elsewhere = null;
  for (const [filter, name] of [["entity.legalName", asked], ...(swapped ? [["entity.legalName", swapped]] : []), ["entity.names", asked], ...(bare ? [["entity.legalName", bare]] : [])]) {
    const found = await search({ [`filter[${filter}]`]: name, "filter[entity.legalAddress.country]": place.country });
    const record = choose(found.filter(({ entity }) => inPlace(place, entity)), asked);
    if (record) return describe(record);
    const same = found.filter(({ entity }) => normalName(entity.legalName.name) === normalName(asked));
    elsewhere ??= same.length === 1 ? same[0] : null;
  }
  // Some companies have their legal seat in one country and their address in another.
  const anywhere = await search({ "filter[entity.legalName]": asked });
  const seated = choose(anywhere.filter(({ entity }) => inPlace(place, entity)), asked);
  if (seated) return describe(seated);
  if (elsewhere) {
    const record = describe(elsewhere);
    return { ...record, in_asked_jurisdiction: false, answer: `Not in ${place.name}: GLEIF lists it in ${elsewhere.entity.jurisdiction}. ${record.answer}` };
  }
  throw missing();
}
