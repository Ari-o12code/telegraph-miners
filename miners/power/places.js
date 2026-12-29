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
const ERCOT = {
  HB_HOUSTON: "houston hub,houston,ercot houston", HB_NORTH: "north hub,ercot north,ercot north hub,ercot", HB_SOUTH: "south hub,ercot south", HB_WEST: "west hub,ercot west", HB_PAN: "panhandle hub,panhandle", HB_BUSAVG: "bus average hub,ercot bus average", HB_HUBAVG: "hub average,ercot hub average",
  LZ_HOUSTON: "houston load zone", LZ_NORTH: "north load zone", LZ_SOUTH: "south load zone", LZ_WEST: "west load zone", LZ_AEN: "austin energy,austin", LZ_CPS: "cps energy,san antonio", LZ_LCRA: "lcra", LZ_RAYBN: "rayburn",
};
const MISO = {
  "ARKANSAS.HUB": "arkansas hub,arkansas", "ILLINOIS.HUB": "illinois hub,illinois", "INDIANA.HUB": "indiana hub,indiana,miso", "LOUISIANA.HUB": "louisiana hub,louisiana", "MICHIGAN.HUB": "michigan hub,michigan", "MINN.HUB": "minnesota hub,minnesota,minn hub", "MS.HUB": "mississippi hub,mississippi", "TEXAS.HUB": "texas hub",
};
const ISO_NE = {
  ".H.INTERNAL_HUB": "internal hub,mass hub,massachusetts hub,h.internal_hub,internal_hub,4000,new england,iso-ne,isone", ".Z.MAINE": "maine,me,z.maine,4001", ".Z.NEWHAMPSHIRE": "new hampshire,nh,z.newhampshire,4002", ".Z.VERMONT": "vermont,vt,z.vermont,4003", ".Z.CONNECTICUT": "connecticut,ct,z.connecticut,4004",
  ".Z.RHODEISLAND": "rhode island,ri,z.rhodeisland,4005", ".Z.SEMASS": "sema,southeast massachusetts,southeastern massachusetts,z.semass,4006", ".Z.WCMASS": "wcma,western massachusetts,central massachusetts,western central massachusetts,z.wcmass,4007", ".Z.NEMASSBOST": "nema,boston,northeast massachusetts,nema/boston,nemassbost,z.nemassbost,4008",
};
const SPP = { SPPNORTH_HUB: "spp north,north spp hub,sppnorth", SPPSOUTH_HUB: "spp south,south spp hub,sppsouth,spp" };
// European bidding zones with an openly published price.
const EUROPE = {
  AT: "austria", BE: "belgium", CH: "switzerland", "DE-LU": "germany,luxembourg,germany-luxembourg,de,lu,de_lu,de/lu", DK1: "west denmark,western denmark", DK2: "east denmark,eastern denmark", FR: "france", NL: "netherlands", NO2: "southern norway", PL: "poland", SE1: "lulea,northern sweden", SE2: "sundsvall", SE3: "stockholm,sweden", SE4: "malmo,southern sweden", NO1: "oslo,norway", NO3: "trondheim", NO4: "tromso,northern norway", NO5: "bergen", SI: "slovenia", HU: "hungary", CZ: "czechia,czech republic", "IT-NORTH": "northern italy,italy north,it_north",
};

const LOOKUP = new Map();
const key = (text) => plain(text).replace(/\s+/g, " ");
for (const [market, table] of [["NYISO", NYISO], ["CAISO", CAISO], ["ERCOT", ERCOT], ["MISO", MISO], ["ISO-NE", ISO_NE], ["SPP", SPP], ["EPEX", EUROPE]]) {
  for (const [id, names] of Object.entries(table)) for (const name of [id, ...names.split(",")]) LOOKUP.set(key(name), { market, id: id === "IT-NORTH" ? "IT-North" : id });
}

const MARKETS = { nyiso: "NYISO", "new york iso": "NYISO", caiso: "CAISO", "california iso": "CAISO", ercot: "ERCOT", miso: "MISO", "iso-ne": "ISO-NE", isone: "ISO-NE", "iso new england": "ISO-NE", spp: "SPP", epex: "EPEX", "nord pool": "EPEX" };
const PREFIX = new RegExp(`^(${Object.keys(MARKETS).join("|")})[\\s:,/-]+(.+)$`);
const ENDING = / (?:(?:bidding|load|price) (?:zone|area)|zone|trading hub|hub)$/;
const OWN = { MISO: /^[A-Z0-9]+(?:\.[A-Z0-9_-]+)+$/, SPP: /^[A-Z0-9][A-Z0-9_.]{2,38}$/ };

export function findPlace(text) {
  const whole = key(text);
  const [, prefix, rest] = whole.match(PREFIX) ?? [];
  const market = MARKETS[prefix];
  const fits = (name) => { const found = LOOKUP.get(name); return found && (!market || found.market === market) ? found : null; };
  const known = [whole, rest, rest && `${rest} hub`, whole.replace(ENDING, ""), rest?.replace(ENDING, "")].filter(Boolean).map(fits).find(Boolean);
  if (known) return known;
  // Other nodes go by their own names.
  const node = text.trim().toUpperCase().slice(prefix ? prefix.length : 0).replace(/^[\s:,/-]+/, "");
  if (Object.hasOwn(OWN, market ?? "")) return OWN[market].test(node) ? { market, id: node } : null;
  if (market && market !== "CAISO") return null;
  if (!market && OWN.MISO.test(node) && !node.endsWith("-APND")) return { market: "MISO", id: node };
  return /^[A-Z0-9][A-Z0-9_.-]{4,38}-(?:APND|[A-Z]?\d*)$|^[A-Z0-9]+(?:_[A-Z0-9.-]+){2,5}$/.test(node) ? { market: "CAISO", id: node } : null;
}

export const needsAccount = (text) => (/\bpjm\b/i.test(text) ? "PJM shares its prices only with registered accounts, so I can't read them. I cover CAISO, ERCOT, MISO, NYISO, ISO New England, SPP and most European bidding zones." : null);
