import { plain } from "../../lib/countries.js";

// New York's load zones, by the name in its files, then other names for each.
const NYISO = {
  "CAPITL": "zone f,capital,capital zone,albany", "CENTRL": "zone c,central,central ny,syracuse", "DUNWOD": "zone i,dunwoodie", "GENESE": "zone b,genesee,rochester", "HUD VL": "zone g,hudson valley,hud_vl,hudvl", "LONGIL": "zone k,long island,longisland",
  "MHK VL": "zone e,mohawk valley,mhk_vl,mhkvl", "MILLWD": "zone h,millwood", "N.Y.C.": "zone j,nyc,n.y.c,new york city", "NORTH": "zone d", "WEST": "zone a,buffalo", "H Q": "hq,h_q,hydro quebec", "NPX": "npx,iso-ne interface,new england interface", "O H": "oh,o_h,ontario interface", "PJM": "pjm interface",
};
const CAISO = {
  "TH_NP15_GEN-APND": "np15,np-15,np 15,th_np15,northern california", "TH_SP15_GEN-APND": "sp15,sp-15,sp 15,th_sp15,southern california", "TH_ZP26_GEN-APND": "zp26,zp-26,zp 26,th_zp26,central california",
  "DLAP_PGAE-APND": "pgae,pg&e,pge,dlap_pgae", "DLAP_SCE-APND": "sce,dlap_sce,southern california edison", "DLAP_SDGE-APND": "sdge,sdg&e,dlap_sdge,san diego", "DLAP_VEA-APND": "vea,dlap_vea",
};
// European bidding zones that have an open licence.
const EUROPE = {
  AT: "austria", BE: "belgium", CH: "switzerland", "DE-LU": "germany,luxembourg,germany-luxembourg,de,lu,de_lu,de/lu", DK1: "west denmark,western denmark", DK2: "east denmark,eastern denmark", FR: "france", NL: "netherlands", NO2: "southern norway", PL: "poland", SE4: "malmo,southern sweden", SI: "slovenia", HU: "hungary", CZ: "czechia,czech republic", "IT-NORTH": "northern italy,italy north,it_north",
};

const LOOKUP = new Map();
const key = (text) => plain(text).replace(/\s+/g, " ");
for (const [market, table] of [["NYISO", NYISO], ["CAISO", CAISO], ["EPEX", EUROPE]]) {
  for (const [id, names] of Object.entries(table)) for (const name of [id, ...names.split(",")]) LOOKUP.set(key(name), { market, id: id === "IT-NORTH" ? "IT-North" : id });
}

export function findPlace(text) {
  const wanted = key(text).replace(/^(nyiso|caiso|epex|new york iso|california iso)[\s:,/-]+/, "").replace(/ (?:bidding zone|load zone|zone|hub|trading hub)$/, "");
  const known = LOOKUP.get(wanted) ?? LOOKUP.get(key(text));
  if (known) return known;
  // Any other California node goes by its own name.
  const node = text.trim().toUpperCase().replace(/^CAISO[\s:,/-]+/, "");
  return /^[A-Z0-9][A-Z0-9_.-]{4,38}-(?:APND|[A-Z]?\d*)$|^[A-Z0-9]+(?:_[A-Z0-9.-]+){2,5}$/.test(node) ? { market: "CAISO", id: node } : null;
}
