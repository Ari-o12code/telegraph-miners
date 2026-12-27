import { plain } from "../../lib/countries.js";

// US airports with airline service: code, city, then other names people use.
const ROWS = `
ATL|Atlanta|hartsfield-jackson
AUS|Austin|austin-bergstrom
ABQ|Albuquerque|sunport
ALB|Albany
ANC|Anchorage|ted stevens
ASE|Aspen
BDL|Hartford|bradley
BHM|Birmingham
BNA|Nashville
BOI|Boise
BOS|Boston|logan
BTV|Burlington
BUF|Buffalo
BUR|Burbank|hollywood burbank,bob hope
BWI|Baltimore|baltimore/washington,thurgood marshall
CHS|Charleston
CLE|Cleveland|hopkins
CLT|Charlotte|charlotte douglas
CMH|Columbus|john glenn
COS|Colorado Springs
CVG|Cincinnati|cincinnati/northern kentucky
DAL|Dallas Love Field|love field
DAY|Dayton
DCA|Washington Reagan|reagan national,ronald reagan,reagan,washington national
DEN|Denver
DFW|Dallas/Fort Worth|dallas fort worth,dallas-fort worth
DSM|Des Moines
DTW|Detroit|detroit metro,metropolitan wayne county
EGE|Eagle County|eagle vail,vail
ELP|El Paso
EWR|Newark|newark liberty
FAT|Fresno
FLL|Fort Lauderdale|fort lauderdale-hollywood
GEG|Spokane
GRR|Grand Rapids|gerald r ford
GSO|Greensboro|piedmont triad
GSP|Greenville-Spartanburg
GUC|Gunnison
HDN|Hayden|steamboat springs,yampa valley
HNL|Honolulu|daniel k inouye
HOU|Houston Hobby|hobby,william p hobby
IAD|Washington Dulles|dulles
IAH|Houston Bush|george bush,bush intercontinental,houston intercontinental
ICT|Wichita
IND|Indianapolis
JAC|Jackson Hole
JAX|Jacksonville
JFK|New York JFK|kennedy,john f kennedy,new york kennedy
KOA|Kona
LAS|Las Vegas|harry reid,mccarran
LAX|Los Angeles
LGA|New York LaGuardia|laguardia,la guardia
LGB|Long Beach
LIH|Lihue|kauai
LIT|Little Rock
MCI|Kansas City
MCO|Orlando
MDW|Chicago Midway|midway
MEM|Memphis
MHT|Manchester
MIA|Miami
MKE|Milwaukee|mitchell
MSN|Madison
MSP|Minneapolis-Saint Paul|minneapolis,minneapolis-st paul,minneapolis/st paul
MSY|New Orleans|louis armstrong
MTJ|Montrose
MYR|Myrtle Beach
OAK|Oakland
OGG|Kahului|maui
OKC|Oklahoma City|will rogers
OMA|Omaha|eppley
ONT|Ontario International
ORD|Chicago O'Hare|o'hare,ohare
ORF|Norfolk
PBI|West Palm Beach|palm beach
PDX|Portland International
PHL|Philadelphia
PHX|Phoenix|sky harbor
PIT|Pittsburgh
PNS|Pensacola
PSP|Palm Springs
PVD|Providence|t f green
PWM|Portland Jetport
RDU|Raleigh-Durham|raleigh,raleigh/durham
RIC|Richmond
RNO|Reno|reno-tahoe
ROC|Rochester
RSW|Fort Myers|southwest florida
SAN|San Diego
SAT|San Antonio
SAV|Savannah
SDF|Louisville|muhammad ali
SEA|Seattle|seattle-tacoma,sea-tac,seatac
SFO|San Francisco
SJC|San Jose|norman y mineta
SJU|San Juan|luis munoz marin
SLC|Salt Lake City
SMF|Sacramento
SNA|Orange County|john wayne,santa ana
SRQ|Sarasota
STL|St. Louis|saint louis,lambert
SYR|Syracuse
TEB|Teterboro
TPA|Tampa
TUL|Tulsa
TUS|Tucson
TVC|Traverse City
TYS|Knoxville
VPS|Destin-Fort Walton Beach|destin
XNA|Northwest Arkansas|fayetteville
`;
// Cities with more than one airport, so the name alone isn't enough.
export const SHARED = { "new york": "JFK, LGA or EWR", chicago: "ORD or MDW", houston: "IAH or HOU", washington: "DCA or IAD", dallas: "DFW or DAL", portland: "PDX or PWM" };

const CITIES = {};
const NAMES = [];
for (const row of ROWS.trim().split("\n")) {
  const [code, city, more] = row.split("|");
  CITIES[code] = city;
  for (const name of [city, ...(more?.split(",") ?? [])]) NAMES.push([plain(name), code]);
}
NAMES.sort((a, b) => b[0].length - a[0].length);

export const cityOf = (code) => (Object.hasOwn(CITIES, code) ? CITIES[code] : null);

const letter = /[a-z0-9]/;
function takeName(text, name) {
  for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1)) {
    if (!letter.test(text[at - 1] ?? "") && !letter.test(text[at + name.length] ?? "")) return at;
  }
  return -1;
}

// Airports named in words, longest names first, in the order they appear.
export function namedAirports(input) {
  let text = plain(input);
  const found = [];
  for (const [name, code] of NAMES) {
    const at = takeName(text, name);
    if (at === -1) continue;
    found.push([at, code]);
    text = text.slice(0, at) + " ".repeat(name.length) + text.slice(at + name.length);
  }
  const shared = Object.keys(SHARED).find((city) => takeName(text, city) !== -1) ?? null;
  return { codes: [...new Set(found.sort((a, b) => a[0] - b[0]).map(([, code]) => code))], shared };
}
