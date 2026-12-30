// Published delivery times by carrier and service, in business days unless a row says otherwise.
// home: inside the carrier's own country. abroad: across a border. A function takes the distance in miles.
const ground = (miles) => (miles === null ? [1, 5] : miles <= 150 ? [1, 1] : miles <= 500 ? [1, 2] : miles <= 1000 ? [2, 3] : miles <= 1800 ? [3, 4] : [4, 5]);
const postal = (miles) => (miles === null ? [2, 5] : miles <= 500 ? [2, 3] : miles <= 1500 ? [3, 4] : [4, 5]);
const priority = (miles) => (miles === null ? [1, 3] : miles <= 250 ? [1, 2] : miles <= 1000 ? [2, 2] : [2, 3]);
const canada = (miles) => (miles === null ? [2, 8] : miles <= 60 ? [1, 2] : miles <= 500 ? [1, 4] : [2, 8]);
const slow = (miles) => (miles === null ? [3, 10] : miles <= 60 ? [1, 3] : miles <= 500 ? [3, 6] : [4, 10]);
const overnight = [1, 1];

// Each service: name, words that name it, days at home, days abroad. The first row is the usual one.
export const CARRIERS = [
  { name: "UPS", from: "US", said: /\bups\b/i, usual: ["Ground", "Worldwide Expedited"], services: [
    ["Ground Saver", /\bground saver|\bsurepost\b|\beconomy\b/i, [2, 7], null], ["Ground", /\bground\b/i, ground, null], ["Next Day Air", /\bnext[- ]day|\bovernight\b/i, overnight, null], ["2nd Day Air", /\b(?:2nd|second|2|two)[- ]day/i, [2, 2], null], ["3 Day Select", /\b(?:3|three)[- ]day/i, [3, 3], null],
    ["Worldwide Express", /\bexpress\b|\bpriority\b/i, null, [1, 3]], ["Worldwide Saver", /\bsaver\b/i, null, [1, 3]], ["Worldwide Expedited", /\bexpedited\b/i, null, [2, 5]], ["Standard", /\bstandard\b/i, null, [2, 7]]] },
  { name: "FedEx", from: "US", said: /\bfed\s?ex\b/i, usual: ["Ground", "International Economy"], services: [
    ["Ground Economy", /\bground economy|\bsmart\s?post\b/i, [2, 7], null], ["Home Delivery", /\bhome delivery\b/i, ground, null], ["Ground", /\bground\b/i, ground, [2, 7]], ["Overnight", /\bovernight\b|\bnext[- ]day/i, overnight, null], ["2Day", /\b(?:2|two|2nd|second)[- ]?day/i, (miles) => (miles > 2700 ? [2, 3] : [2, 2]), null], ["Express Saver", /\bexpress saver|\b(?:3|three)[- ]day/i, [3, 3], null],
    ["International First", /\binternational first\b/i, null, [1, 3]], ["International Priority", /\bpriority\b|\bexpress\b/i, overnight, [1, 3]], ["International Economy", /\beconomy\b/i, [2, 7], [2, 5]], ["International Connect Plus", /\bconnect plus\b/i, null, [2, 5]]] },
  { name: "USPS", from: "US", said: /\busps\b|\bu\.?s\.? postal|\bpostal service\b|\bus mail\b/i, usual: ["Ground Advantage", "Priority Mail International"], services: [
    ["Priority Mail Express", /\bpriority (?:mail )?express|\bexpress mail\b|\bovernight\b|\bnext[- ]day|\bexpress\b/i, [1, 3], [3, 5]], ["Priority Mail", /\bpriority\b/i, priority, null], ["Media Mail", /\bmedia mail\b|\blibrary mail\b/i, [2, 8], null], ["Ground Advantage", /\bground\b|\badvantage\b|\bparcel select\b/i, postal, null], ["First-Class Mail", /\bfirst[- ]class\b|\bletters?\b|\bpostcards?\b/i, [1, 5], [6, 20]],
    ["Priority Mail International", /\binternational\b|\bpriority\b/i, null, [6, 10]]] },
  { name: "DHL Paket", from: "DE", said: /\bdhl paket\b|\bdeutsche post\b/i, usual: ["Paket", "Paket International"], services: [["Paket", /\bpaket\b/i, [1, 2], [4, 12]]] },
  { name: "DHL eCommerce", from: "US", said: /\bdhl e-?commerce\b|\bdhl global mail\b/i, usual: ["Expedited", "Parcel International"], services: [["Expedited Max", /\bmax\b/i, [2, 3], null], ["Ground", /\bground\b/i, [3, 8], null], ["Expedited", /\bexpedited\b/i, [2, 5], null], ["Parcel International", /\binternational\b/i, null, [4, 10]]] },
  { name: "DHL Express", from: null, said: /\bdhl\b/i, usual: ["Domestic Express", "Express Worldwide"], services: [["Express Worldwide", /\bworldwide\b|\bexpress\b/i, overnight, "express"], ["Economy Select", /\beconomy\b/i, [1, 3], [2, 6]]] },
  { name: "TNT", from: null, said: /\btnt\b/i, usual: ["Express", "Express"], services: [["Economy Express", /\beconomy\b/i, [1, 3], [2, 6]], ["Express", /\bexpress\b/i, overnight, "express"]] },
  { name: "Royal Mail", from: "GB", said: /\broyal mail\b/i, usual: ["Tracked 48", "International Standard"], services: [
    ["Special Delivery Guaranteed", /\bspecial delivery\b|\bguaranteed\b|\bnext[- ]day/i, overnight, null], ["Tracked 24", /\btracked 24\b|\b(?:1st|first)[- ]class\b/i, [1, 2], null], ["Tracked 48", /\btracked 48\b|\b(?:2nd|second)[- ]class\b/i, [2, 3], null], ["International Economy", /\beconomy\b|\bsurface\b/i, null, [10, 60]], ["International Tracked", /\btracked\b(?! (?:24|48))|\bsigned\b/i, [2, 3], "tracked"], ["International Standard", /\bstandard\b/i, null, "standard"]] },
  { name: "Parcelforce", from: "GB", said: /\bparcel\s?force\b/i, usual: ["express48", "Global Express"], services: [["express24", /\b24\b|\bnext[- ]day/i, overnight, null], ["express48", /\b48\b/i, [2, 2], null], ["Global Express", /\bexpress\b/i, null, [1, 4]], ["Global Priority", /\bpriority\b|\bvalue\b/i, null, [4, 8]]] },
  { name: "Evri", from: "GB", said: /\bevri\b|\bhermes (?:uk|parcelnet)\b/i, usual: ["Standard", "International"], services: [["Next Day", /\bnext[- ]day/i, overnight, null], ["Standard", /\bstandard\b|\beconomy\b/i, [2, 5], null], ["International", /\binternational\b/i, null, [3, 9]]] },
  { name: "DPD", from: "DE", said: /\bdpd\b/i, usual: ["Classic", "Classic"], services: [["Express", /\bexpress\b|\bnext[- ]day/i, overnight, [1, 3]], ["Classic", /\bclassic\b/i, [1, 2], [1, 5]]] },
  { name: "GLS", from: "DE", said: /\bgls\b/i, usual: ["BusinessParcel", "EuroBusinessParcel"], services: [["Express", /\bexpress\b/i, overnight, null], ["BusinessParcel", /\bparcel\b/i, [1, 2], [1, 8]]] },
  { name: "La Poste Colissimo", from: "FR", said: /\bcolissimo\b|\bla poste\b/i, usual: ["Colissimo", "Colissimo International"], services: [["Colissimo", /\bcolissimo\b/i, [2, 2], [3, 8]]] },
  { name: "Chronopost", from: "FR", said: /\bchronopost\b/i, usual: ["Chrono 13", "Chrono Classic"], services: [["Chrono 13", /\b13\b|\bnext[- ]day/i, overnight, null], ["Chrono Classic", /\bclassic\b/i, null, [2, 5]], ["Chrono Express", /\bexpress\b/i, null, [1, 3]]] },
  { name: "StarTrack", from: "AU", said: /\bstar\s?track\b/i, usual: ["Premium", null], services: [["Premium", /\bpremium\b/i, overnight, null]] },
  { name: "Hermes", from: "DE", said: /\bhermes\b/i, usual: ["Standard", "International"], services: [["Standard", /\bstandard\b/i, [1, 3], null], ["International", /\binternational\b/i, null, [3, 7]]] },
  { name: "Canada Post", from: "CA", said: /\bcanada post\b/i, usual: ["Expedited Parcel", "Xpresspost International"], services: [["Priority", /\bpriority\b/i, overnight, null], ["Xpresspost", /\bxpress\s?post\b|\bexpress\b/i, [1, 3], [4, 7]], ["Expedited Parcel", /\bexpedited\b/i, canada, [4, 7]], ["Regular Parcel", /\bregular\b|\bstandard\b/i, slow, null], ["Tracked Packet", /\btracked packet\b/i, null, [6, 10]], ["Small Packet", /\bsmall packet\b/i, null, [6, 12]]] },
  { name: "Purolator", from: "CA", said: /\bpurolator\b/i, usual: ["Ground", "Express International"], services: [["Express", /\bexpress\b|\bovernight\b|\bnext[- ]day/i, [1, 2], [1, 4]], ["Ground", /\bground\b/i, [1, 6], [2, 7]]] },
  { name: "Australia Post", from: "AU", said: /\baustralia post\b|\bauspost\b/i, usual: ["Parcel Post", "International Standard"], services: [["Express Post", /\bexpress\b/i, [1, 3], [2, 5]], ["Parcel Post", /\bparcel post\b|\bstandard\b|\bregular\b/i, (miles) => (miles === null ? [2, 6] : miles <= 300 ? [2, 4] : [3, 6]), [6, 15]]] },
  { name: "Amazon Logistics", from: "US", said: /\bamazon\b/i, usual: ["Prime", "Global"], services: [["Prime", /\bprime\b/i, [1, 2], null], ["Same-Day", /\bsame[- ]day/i, [0, 0], null], ["Standard shipping", /\bstandard\b|\bfree shipping\b/i, [3, 5], null], ["Global", /\bglobal\b|\binternational\b/i, null, [6, 18]]] },
  { name: "OnTrac", from: "US", said: /\bon\s?trac\b/i, usual: ["Ground", null], services: [["Ground", /\bground\b/i, ground, null]] },
  { name: "EMS", from: null, said: /\bems\b/i, usual: ["Express Mail Service", "Express Mail Service"], services: [["Express Mail Service", /\bems\b/i, [1, 3], [4, 10]]] },
  { name: "AliExpress Standard Shipping", from: "CN", said: /\bali\s?express\b|\bcainiao\b/i, usual: ["Standard", "Standard"], services: [["Super Economy", /\beconomy\b/i, [3, 7], [15, 35]], ["Standard", /\bstandard\b/i, [2, 5], [7, 15]]], calendar: true },
  { name: "ePacket", from: "CN", said: /\be-?packet\b/i, usual: ["ePacket", "ePacket"], services: [["ePacket", /\bpacket\b/i, null, [10, 20]]], calendar: true },
  { name: "China Post", from: "CN", said: /\bchina post\b/i, usual: ["Registered Air Mail", "Registered Air Mail"], services: [["Registered Air Mail", /\bmail\b/i, [3, 7], [15, 35]]], calendar: true },
  { name: "YunExpress", from: "CN", said: /\byun\s?express\b|\byanwen\b/i, usual: ["Direct Line", "Direct Line"], services: [["Direct Line", /\bline\b/i, null, [7, 14]]], calendar: true },
  { name: "SF Express", from: "CN", said: /\bsf express\b|\bshunfeng\b/i, usual: ["Standard Express", "International Express"], services: [["Standard Express", /\bstandard\b/i, [1, 3], [3, 7]]] },
  { name: "Blue Dart", from: "IN", said: /\bblue ?dart\b/i, usual: ["Domestic Priority", "International"], services: [["Surfaceline", /\bsurface\b|\bground\b/i, [3, 7], null], ["Domestic Priority", /\bpriority\b/i, [1, 3], [3, 6]]] },
  { name: "Delhivery", from: "IN", said: /\bdelhivery\b/i, usual: ["Surface", null], services: [["Express", /\bexpress\b/i, [1, 3], null], ["Surface", /\bsurface\b/i, [3, 7], null]] },
  { name: "India Post", from: "IN", said: /\bindia post\b|\bspeed post\b/i, usual: ["Speed Post", "International EMS"], services: [["Speed Post", /\bspeed\b/i, [1, 5], [5, 12]]] },
  { name: "Japan Post", from: "JP", said: /\bjapan post\b/i, usual: ["Yu-Pack", "EMS"], services: [["Yu-Pack", /\byu/i, [1, 2], [3, 8]]] },
  { name: "Aramex", from: null, said: /\baramex\b/i, usual: ["Domestic Express", "Priority Express"], services: [["Economy", /\beconomy\b|\bvalue\b/i, [2, 5], [5, 10]], ["Priority Express", /\bpriority\b|\bexpress\b/i, [1, 3], [2, 5]]] },
  { name: "GIG Logistics", from: "NG", said: /\bgig\b|\bgigl\b|\bgig logistics\b/i, usual: ["Standard", "International"], services: [["Standard", /\bstandard\b/i, [1, 4], [5, 10]]] },
];

// Freight without a named parcel carrier. A function takes miles by road.
export const FREIGHT = [
  { name: "Full truckload", said: /\bftl\b|\bfull[- ]truck\s?load|\btruck\s?load\b|\bteam driver/i, days: (miles) => { const drive = miles === null ? 5 : Math.max(1, Math.ceil((miles * 1.2) / 550)); return [Math.max(1, drive - 1), drive]; }, note: "One driver covers about 500 to 600 miles a day under US hours of service." },
  { name: "Less-than-truckload", said: /\bltl\b|\bless[- ]than[- ]truck\s?load|\bpallets?\b|\bgroupage\b/i, days: (miles) => (miles === null ? [1, 7] : miles <= 300 ? [1, 2] : miles <= 800 ? [2, 3] : miles <= 1500 ? [3, 5] : [4, 7]), note: "LTL freight stops at terminals, so it takes longer than a direct truck." },
  { name: "Rail freight", said: /\brail\b|\btrain\b|\bintermodal\b/i, days: (miles, { land }) => (land ? [12, 20] : miles === null ? [3, 9] : [Math.max(2, Math.round(miles / 500)), Math.max(4, Math.round(miles / 330) + 2)]), note: "Terminal handling at each end is included." },
  { name: "Air freight", said: /\bair (?:freight|cargo)\b|\bairfreight\b|\bby air\b|\bflown\b|\bplane\b/i, days: (miles, { same }) => (same ? [1, 3] : [3, 7]), note: "Add 1 to 3 days for customs and final delivery." },
  { name: "Road freight", said: /\broad (?:freight|haulage|transport)\b|\btruck(?:ing|ed)?\b|\blorry\b|\bby road\b|^freight$/im, days: (miles, { same }) => { const drive = miles === null ? 4 : Math.max(1, Math.ceil((miles * 1.2) / 550)); return same ? [drive, drive + 2] : [drive + 1, drive + 5]; }, note: "Border checks and terminal stops are the main cause of delay." },
  { name: "Ocean freight", said: /\bocean\b|\bsea\s?(?:freight|cargo|mail)?\b|\bvessel\b|\bship(?:ped)? by (?:sea|boat)|\bboat\b|\bcontainer\b|\bfcl\b|\blcl\b|\bmaersk\b|\bmsc\b|\bcma cgm\b|\bhapag|\bcosco\b|\bevergreen\b|\bone line\b|\bcargo ship\b|\bport\b/i, sea: true, note: "That is port to port. Add 3 to 7 days for customs and inland haulage, and about a week for a shared container." },
];
export const LINES = [["Maersk", /\bmaersk\b/i], ["MSC", /\bmsc\b/i], ["CMA CGM", /\bcma\b/i], ["Hapag-Lloyd", /\bhapag/i], ["COSCO", /\bcosco\b/i], ["Evergreen", /\bevergreen\b/i], ["ONE", /\bocean network express\b/i]];

// Port to port in days, by coast. Asia to Europe sails round the Cape of Good Hope.
const SEA = `EA USW 14 22|EA USE 28 38|EA EUN 35 48|EA MED 34 46|EA SEA 5 12|EA SAS 14 22|EA GULF 18 28|EA AUS 14 25|EA WAF 35 50|EA EAF 22 34|EA SAF 22 32|EA SAE 32 44|EA SAW 28 38|EA EA 2 7
SEA USW 20 28|SEA USE 30 40|SEA EUN 30 42|SEA MED 28 40|SEA SAS 7 14|SEA GULF 12 20|SEA AUS 8 18|SEA WAF 28 42|SEA EAF 14 25|SEA SAF 14 24|SEA SAE 26 38|SEA SAW 32 44|SEA SEA 2 8
SAS USW 28 40|SAS USE 28 38|SAS EUN 25 36|SAS MED 25 36|SAS GULF 4 10|SAS AUS 18 28|SAS WAF 28 40|SAS EAF 10 18|SAS SAF 16 24|SAS SAE 28 40|SAS SAW 38 50|SAS SAS 2 8
GULF EUN 28 38|GULF MED 25 36|GULF USE 30 42|GULF USW 32 44|GULF AUS 20 30|GULF EAF 8 16|GULF WAF 25 38|GULF SAF 14 22|GULF SAE 28 40|GULF GULF 1 5
EUN USE 10 18|EUN USW 25 35|EUN MED 7 14|EUN AUS 40 55|EUN WAF 14 25|EUN EAF 28 42|EUN SAF 18 26|EUN SAE 16 25|EUN SAW 22 32|EUN EUN 2 7
MED USE 12 22|MED USW 28 38|MED AUS 38 52|MED WAF 12 24|MED EAF 25 38|MED SAF 20 30|MED SAE 15 24|MED SAW 22 32|MED MED 2 8
USE USW 16 25|USE AUS 32 45|USE WAF 18 32|USE EAF 32 45|USE SAF 20 32|USE SAE 14 24|USE SAW 10 20|USE USE 3 8
USW AUS 18 30|USW WAF 35 50|USW EAF 32 45|USW SAF 35 48|USW SAE 28 38|USW SAW 12 24|USW USW 3 10
AUS WAF 32 45|AUS EAF 22 34|AUS SAF 18 28|AUS SAE 32 45|AUS SAW 25 38|AUS AUS 3 9
WAF EAF 20 32|WAF SAF 10 18|WAF SAE 14 26|WAF SAW 28 40|WAF WAF 3 10|EAF SAF 6 14|EAF SAE 24 36|EAF EAF 3 9|SAF SAE 12 20|SAF SAF 2 6|SAE SAW 18 30|SAE SAE 3 10|SAW SAW 3 10`.split(/[|\n]/).map((row) => row.split(" "));
export const seaDays = (a, b) => { const row = SEA.find(([from, to]) => (from === a && to === b) || (from === b && to === a)); return row ? [Number(row[2]), Number(row[3])] : null; };

const COASTS = {
  EA: "CN HK TW JP KR MO KP", SEA: "SG MY TH VN ID PH KH MM BN LA", SAS: "IN PK BD LK MV NP", GULF: "AE SA QA KW BH OM IQ IR JO YE", AUS: "AU NZ PG FJ", EUN: "GB IE NL BE DE DK SE NO FI PL EE LV LT FR PT IS LU CH AT CZ SK HU", MED: "ES IT GR TR HR SI MT CY IL LB EG LY TN DZ MA AL ME RO BG UA GE RS BA MK SY",
  WAF: "NG GH CI SN BJ TG CM GA CG CD AO GN SL LR GM GW MR ML BF NE TD CV", EAF: "KE TZ DJ SO MZ MG MU SC UG RW BI ET SD SS ER ZM MW", SAF: "ZA NA BW ZW SZ LS", SAE: "BR AR UY PY VE GY SR", SAW: "CL PE EC CO BO", USE: "DO JM TT BS BB HT CU PR GT HN NI CR PA SV BZ MX BM",
};
export const coastOf = ({ country, lon }) => (/^(?:US|CA)$/.test(country) ? (lon !== null && lon < -105 ? "USW" : "USE") : Object.keys(COASTS).find((key) => COASTS[key].split(" ").includes(country)) ?? null);
const NEAR = "US CA GB IE NL BE DE DK SE NO FI PL FR PT LU CH AT CZ SK HU ES IT GR SG HK JP KR CN TW AU NZ AE MX".split(" ");
export const EUROPE = "GB IE NL BE DE DK SE NO FI PL EE LV LT FR PT IS LU CH AT CZ SK HU ES IT GR HR SI MT CY RO BG AL RS BA MK ME UA MD LI MC".split(" ");

// Days abroad that depend on where the parcel goes.
export function abroad(kind, from, to) {
  const inEurope = EUROPE.includes(from) && EUROPE.includes(to);
  if (kind === "express") return inEurope ? [1, 2] : NEAR.includes(from) && NEAR.includes(to) ? [1, 3] : [2, 5];
  if (kind === "tracked") return inEurope ? [3, 5] : [5, 7];
  return inEurope ? [3, 5] : [6, 7];
}
