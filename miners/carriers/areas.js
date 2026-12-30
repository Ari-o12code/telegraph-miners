import { findCountry, plain } from "../../lib/countries.js";
import { endOf } from "../arrivals/route.js";

// US states by the first three digits of a ZIP code.
const STATES = "005 NY|010-027 MA|028-029 RI|030-038 NH|039-049 ME|050-059 VT|060-069 CT|070-089 NJ|100-149 NY|150-196 PA|197-199 DE|200 DC|201 VA|202-205 DC|206-219 MD|220-246 VA|247-268 WV|270-289 NC|290-299 SC|300-319 GA|320-339 FL|341-349 FL|350-369 AL|370-385 TN|386-397 MS|398-399 GA|400-427 KY|430-459 OH|460-479 IN|480-499 MI|500-528 IA|530-549 WI|550-567 MN|569 DC|570-577 SD|580-588 ND|590-599 MT|600-629 IL|630-658 MO|660-679 KS|680-693 NE|700-714 LA|716-729 AR|730-732 OK|733 TX|734-749 OK|750-799 TX|800-816 CO|820-831 WY|832-838 ID|840-847 UT|850-865 AZ|870-884 NM|885 TX|889-898 NV|900-961 CA|967-968 HI|970-979 OR|980-994 WA|995-999 AK|006-007 PR|008 VI|009 PR|969 GU|090-098 AE|340 AA|962-966 AP".split("|").map((row) => { const [range, state] = row.split(" "); const [low, high = low] = range.split("-").map(Number); return { low, high, state }; });
export const NAMES = Object.fromEntries("AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC Washington, DC|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington State|WV West Virginia|WI Wisconsin|WY Wyoming|PR Puerto Rico|VI the US Virgin Islands|GU Guam|AE military mail for Europe and the Middle East|AP military mail for the Pacific|AA military mail for the Americas".split("|").map((row) => [row.slice(0, 2), row.slice(3)]));
export const stateOfZip = (zip) => { const three = Number(zip.slice(0, 3)); return STATES.find(({ low, high }) => three >= low && three <= high)?.state ?? null; };

const LAND = { PR: "PR", VI: "VI", GU: "GU", AS: "AS", MP: "MP" };
const TERRITORIES = [["PR", /\bpuerto rico\b/i], ["VI", /\b(?:us |u\.s\. )?virgin islands\b/i], ["GU", /\bguam\b/i], ["AS", /\bamerican samoa\b/i], ["MP", /\bnorthern mariana|\bsaipan\b/i]];
NAMES.AS = "American Samoa";
NAMES.MP = "the Northern Mariana Islands";
// British postcodes that couriers treat as offshore or remote.
const REMOTE_UK = /^(?:HS|IV|KW|ZE|PH(?:1[7-9]|[2-4]\d|50)|PA(?:[2-7]\d)|KA2[78]|BT|IM|JE|GY|TR2[1-5]|AB(?:3[1-8]|4\d|5[1-6]))\d*/i;
const UK_NAMES = { BT: "Northern Ireland", IM: "the Isle of Man", JE: "Jersey", GY: "Guernsey", HS: "the Outer Hebrides", ZE: "Shetland", KW: "Orkney and the far north of Scotland", IV: "the Scottish Highlands", PH: "the Scottish Highlands", TR: "the Isles of Scilly", PA: "Argyll and its islands", KA: "Arran and Cumbrae", AB: "the north of Aberdeenshire" };

// Countries whose postal codes have five digits, as US ZIP codes do.
const FIVE = "DE FR ES IT MX TR FI SE GR EE HR UA MY TH ID SA KR EG KE PK MA DZ TN RS BA ME CU DO GT PE UY LK VN KW LA MM MN NP SN TW MC".split(" ");
// Reads an address, a postal code or a place into a country, a state and what is special about it.
export function readArea(area, text) {
  const all = `${area}\n${text}`;
  const box = /\bp\.?\s?o\.?\s?box\b|\bpost office box\b/i.test(all);
  const military = /\b(?:APO|FPO|DPO)\b/.test(all) || /\bmilitary (?:address|mail|base)/i.test(all);
  const extra = { box, rural: /\brural\b|\bremote\b|\bfarm\b|\bisland\b/i.test(all) };
  for (const source of [area, text]) {
    const uk = source.match(/\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/i) ?? source.match(/\b(?:postcodes?|area)\s+([A-Z]{1,2}\d[A-Z\d]?)\b/i);
    if (uk && !/\bflight\b/i.test(source)) { const code = uk[1].toUpperCase(); const letters = code.match(/^[A-Z]+/)[0]; const far = REMOTE_UK.test(code); return { ...extra, country: /^(?:IM|JE|GY)$/.test(letters) ? letters.replace("GY", "GG") : "GB", remote: far, label: `${code}${uk[2] ? ` ${uk[2].toUpperCase()}` : ""}${far && UK_NAMES[letters] ? `, in ${UK_NAMES[letters]}` : ", in the United Kingdom"}` }; }
    const states = { NSW: "New South Wales", VIC: "Victoria", QLD: "Queensland", SA: "South Australia", WA: "Western Australia", TAS: "Tasmania", NT: "the Northern Territory", ACT: "Canberra and the ACT" };
    const aussie = source.match(/\b(NSW|VIC|QLD|SA|WA|TAS|NT|ACT),?\s+(\d{4})(?!\d)/);
    if (aussie) return { ...extra, country: "AU", remote: aussie[1] === "NT" || extra.rural, label: `${aussie[2]}, in ${states[aussie[1]]}, Australia` };
    const canada = source.match(/\b([ABCEGHJ-NPRSTVXY]\d[A-Z])\s?(\d[A-Z]\d)\b/i);
    if (canada) { const code = canada[1].toUpperCase(); return { ...extra, country: "CA", remote: code[1] === "0" || /^[XY]/.test(code), label: `${code} ${canada[2].toUpperCase()}, in Canada` }; }
    if (/\bindia\b|\bpin(?:code)?\b|\b[1-8]\d{5}\b/i.test(source)) { const pin = source.match(/\b([1-8]\d{5})\b/); if (pin && (/\bindia\b|\bpin(?:code)?\b/i.test(all) || /\bblue ?dart|\bdelhivery|\bdtdc|\bekart|\bindia post|\bxpressbees|\becom express/i.test(all))) return { ...extra, country: "IN", remote: /^(?:19|79|74[4])/.test(pin[1]), label: `PIN ${pin[1]}, in India` }; }
    const zip = source.match(/(?<![\d-])(\d{5})(?:-\d{4})?(?!\d)/);
    const other = findCountry(plain(source.replace(/\d+/g, " "))) ?? null;
    // "10115 Berlin" and "75011 Paris": the town after the digits says which country's code it is.
    const town = zip && (source.slice(zip.index + zip[0].length).match(/^\s*,?\s*(\p{Lu}[\p{L}'-]+(?: \p{Lu}[\p{L}'-]+)?)/u)?.[1] ?? source.slice(0, zip.index).match(/(?:^|[\s,])(\p{Lu}[\p{L}'-]{2,}),?\s*$/u)?.[1]);
    const end = town && !/^(?:USA?|United)$/.test(town) ? endOf(town) : null;
    if (end?.country && FIVE.includes(end.country)) return { ...extra, country: end.country, state: null, lat: end.lat, label: `${zip[1]} ${end.name}` };
    if (zip && !/\b(?:germany|france|spain|italy|mexico|turkey|thailand|malaysia|indonesia|finland|sweden|poland|ukraine|kenya|saudi|korea|egypt)\b/i.test(source) && !(other && other !== "US")) {
      const state = zip[1] === "96799" ? "AS" : /^9695[012]$/.test(zip[1]) ? "MP" : stateOfZip(zip[1]);
      if (!state) return { ...extra, country: "US", invalid: true, label: `ZIP ${zip[1]}` };
      return { ...extra, country: LAND[state] ?? "US", state, military: /^A[EAP]$/.test(state), label: `ZIP ${zip[1]}${/^A[EAP]$/.test(state) ? `, ${NAMES[state]}` : `, in ${NAMES[state]}`}` };
    }
    const territory = TERRITORIES.find(([, pattern]) => pattern.test(source));
    if (territory) return { ...extra, country: territory[0], state: territory[0], label: NAMES[territory[0]] };
    if (military) return { ...extra, country: "US", state: "AE", military: true, label: "a military address (APO, FPO or DPO)" };
  }
  const tries = [area, area.split(",").slice(-2).join(","), area.split(",").at(-1), text.match(/\b(?:to|in|at|serve[sd]?|cover[sed]*|reach\w*|near|around|for|within|into)\s+(?:the |a |my )?((?:\p{Lu}[\p{L}'.-]*,? ?){1,4})/u)?.[1], text.match(/\b(?:to|in|serve[sd]?|cover[sed]*|reach\w*)\s+(?:the )?([a-z ]{3,30}?)(?=[?.,]|$| for | with | by )/i)?.[1]].filter(Boolean);
  if (/\b(?:scottish )?highlands\b/i.test(all) && /\bscot|\buk\b|\bbrit/i.test(all)) return { ...extra, country: "GB", remote: true, label: "the Scottish Highlands" };
  for (const one of tries.map((part) => part.replace(/\bp\.?\s?o\.?\s?box\w*\s*\d*|\b(?:rural|remote|parts? of|outer|downtown|central)\b|\b\d{4,6}\b|\b[A-Z]\d{2}(?: [A-Z\d]{4})?\b/gi, " ").trim()).filter((part) => part.length > 1 && !/^p\.?o\.?$/i.test(part))) {
    const end = endOf(one);
    if (end?.country) return { ...extra, country: end.country, state: end.state ?? null, lat: end.lat, label: end.name };
  }
  if (box) return { ...extra, country: null, label: "a PO Box" };
  return null;
}
