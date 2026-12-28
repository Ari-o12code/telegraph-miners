import { unavailable } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";
import { normalName, withoutForm } from "./names.js";

const MAX_BYTES = 1_000_000;
const unreadable = (name) => unavailable(`${name} sent an unreadable answer. Try again shortly.`);
const ask = async (host, path, name, more = {}) => (await fetchJson(`https://${host}${path}`, { name, hosts: [host], missing: [400, 404], maxBytes: MAX_BYTES, ...more })).data;
const day = (value) => (/^\d{4}-\d{2}-\d{2}/.test(value ?? "") ? value.slice(0, 10) : null);

// Sole traders are left out everywhere: their company name is a person's name.
const france = {
  name: "Annuaire des Entreprises", id: (text) => text.replace(/^FR/i, "").match(/^\d{9}$/)?.[0], idName: "SIREN",
  async find(text) {
    const data = await ask("recherche-entreprises.api.gouv.fr", `/search?${new URLSearchParams({ q: text, per_page: "25", page: "1" })}`, this.name);
    if (!Array.isArray(data?.results)) throw unreadable(this.name);
    return data.results.filter((row) => row && !String(row.nature_juridique ?? "1").startsWith("1")).map((row) => ({
      id: row.siren, name: row.nom_raison_sociale ?? row.nom_complet, active: { A: true, C: false }[row.etat_administratif] ?? null, why: row.date_fermeture ? `closed ${day(row.date_fermeture)}` : null,
      address: row.siege?.adresse ?? null, incorporated: day(row.date_creation),
    }));
  },
};

const norway = {
  name: "Brønnøysund Register Centre", id: (text) => text.replace(/^NO/i, "").replace(/MVA$/i, "").match(/^\d{9}$/)?.[0], idName: "organisation number",
  async find(text) {
    const number = this.id(text);
    const data = await ask("data.brreg.no", `/enhetsregisteret/api/enheter${number ? `/${number}` : `?${new URLSearchParams({ navn: text, size: "50" })}`}`, this.name);
    const rows = data === null ? [] : number ? [data] : data?._embedded?.enheter ?? (data?.page ? [] : null);
    if (!rows) throw unreadable(this.name);
    return rows.filter((row) => row && row.organisasjonsform?.kode !== "ENK").map((row) => {
      const at = row.forretningsadresse;
      const why = row.slettedato ? `deleted ${day(row.slettedato)}` : row.konkurs ? "bankrupt" : row.underTvangsavviklingEllerTvangsopplosning ? "being wound up by a court" : row.underAvvikling ? "being wound up" : null;
      return { id: row.organisasjonsnummer, name: row.navn, active: !row.slettedato && !row.konkurs, why, address: at ? [...(at.adresse ?? []), [at.postnummer, at.poststed].filter(Boolean).join(" "), at.landkode].filter(Boolean).join(", ") : null, incorporated: day(row.stiftelsesdato) };
    });
  },
};

const finland = {
  name: "Finnish Patent and Registration Office", id: (text) => text.replace(/^FI/i, "").replace(/^(\d{7})(\d)$/, "$1-$2").match(/^\d{7}-\d$/)?.[0], idName: "business ID",
  async find(text) {
    const number = this.id(text);
    const data = await ask("avoindata.prh.fi", `/opendata-ytj-api/v3/companies?${new URLSearchParams(number ? { businessId: number } : { name: text })}`, this.name);
    if (!Array.isArray(data?.companies)) throw unreadable(this.name);
    return data.companies.filter(Boolean).map((row) => {
      const at = row.addresses?.find(({ type }) => type === 1) ?? row.addresses?.[0];
      const city = at?.postOffices?.find(({ languageCode }) => languageCode === "1")?.city;
      const trouble = row.companySituations?.map(({ type }) => ({ KONK: "bankrupt", SELTILA: "being wound up", SANE: "being restructured" })[type]).find(Boolean) ?? null;
      return {
        id: row.businessId?.value, name: row.names?.find(({ type, endDate }) => type === "1" && !endDate)?.name, active: row.tradeRegisterStatus === "1" && !row.endDate && trouble !== "bankrupt", why: row.endDate ? `ended ${day(row.endDate)}` : trouble,
        address: at?.street ? [[at.street, at.buildingNumber].filter(Boolean).join(" "), [at.postCode, city].filter(Boolean).join(" ")].join(", ") : null, incorporated: day(row.registrationDate),
      };
    });
  },
};

const czechia = {
  name: "Czech ARES", id: (text) => text.replace(/^CZ/i, "").match(/^\d{8}$/)?.[0], idName: "IČO",
  async find(text) {
    const number = this.id(text);
    const base = "/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty";
    const data = number ? await ask("ares.gov.cz", `${base}/${number}`, this.name) : await ask("ares.gov.cz", `${base}/vyhledat`, this.name, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ obchodniJmeno: text, pocet: 50, start: 0 }) });
    const rows = data === null ? [] : number ? [data] : data?.ekonomickeSubjekty;
    if (!Array.isArray(rows)) throw unreadable(this.name);
    return rows.filter((row) => row && !/^10\d$/.test(row.pravniForma ?? "")).map((row) => ({
      id: row.ico, name: row.obchodniJmeno, active: !row.datumZaniku, why: row.datumZaniku ? `ended ${day(row.datumZaniku)}` : null, address: row.sidlo?.textovaAdresa ?? null, incorporated: day(row.datumVzniku),
    }));
  },
};

export const REGISTERS = { FR: france, NO: norway, FI: finland, CZ: czechia };

// The one record with the name asked for, or null when none or several fit.
export function pick(rows, asked) {
  const wanted = normalName(asked);
  const exact = rows.filter(({ name }) => normalName(name) === wanted);
  // A register that keeps the legal form apart lists only the bare name.
  const loose = rows.filter(({ name }) => {
    const plain = normalName(name);
    return withoutForm(plain) === withoutForm(wanted) && (plain === withoutForm(plain) || wanted === withoutForm(wanted));
  });
  for (const group of [exact, loose]) {
    if (group.length === 1) return group[0];
    const active = group.filter(({ active }) => active);
    if (active.length === 1) return active[0];
    if (group.length > 0) return null;
  }
  return null;
}

export async function searchNational(country, asked) {
  const register = Object.hasOwn(REGISTERS, country) ? REGISTERS[country] : null;
  if (!register) return null;
  const number = register.id(asked.replace(/\s/g, ""));
  const rows = (await register.find(number ?? asked)).filter(({ id, name }) => typeof id === "string" && typeof name === "string");
  const found = number ? rows.find(({ id }) => id === number) : pick(rows, asked);
  return found ? { ...found, source: register.name, idName: register.idName } : null;
}
