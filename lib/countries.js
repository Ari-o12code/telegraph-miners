// ISO 3166 codes and English short names.
const ROWS = `
AD AND Andorra
AE ARE United Arab Emirates
AF AFG Afghanistan
AG ATG Antigua and Barbuda
AI AIA Anguilla
AL ALB Albania
AM ARM Armenia
AO AGO Angola
AR ARG Argentina
AS ASM American Samoa
AT AUT Austria
AU AUS Australia
AW ABW Aruba
AX ALA Åland Islands
AZ AZE Azerbaijan
BA BIH Bosnia and Herzegovina
BB BRB Barbados
BD BGD Bangladesh
BE BEL Belgium
BF BFA Burkina Faso
BG BGR Bulgaria
BH BHR Bahrain
BI BDI Burundi
BJ BEN Benin
BL BLM Saint Barthélemy
BM BMU Bermuda
BN BRN Brunei
BO BOL Bolivia
BQ BES Caribbean Netherlands
BR BRA Brazil
BS BHS Bahamas
BT BTN Bhutan
BW BWA Botswana
BY BLR Belarus
BZ BLZ Belize
CA CAN Canada
CD COD Democratic Republic of the Congo
CF CAF Central African Republic
CG COG Republic of the Congo
CH CHE Switzerland
CI CIV Ivory Coast
CK COK Cook Islands
CL CHL Chile
CM CMR Cameroon
CN CHN China
CO COL Colombia
CR CRI Costa Rica
CU CUB Cuba
CV CPV Cape Verde
CW CUW Curaçao
CY CYP Cyprus
CZ CZE Czechia
DE DEU Germany
DJ DJI Djibouti
DK DNK Denmark
DM DMA Dominica
DO DOM Dominican Republic
DZ DZA Algeria
EC ECU Ecuador
EE EST Estonia
EG EGY Egypt
EH ESH Western Sahara
ER ERI Eritrea
ES ESP Spain
ET ETH Ethiopia
FI FIN Finland
FJ FJI Fiji
FK FLK Falkland Islands
FM FSM Micronesia
FO FRO Faroe Islands
FR FRA France
GA GAB Gabon
GB GBR United Kingdom
GD GRD Grenada
GE GEO Georgia
GF GUF French Guiana
GG GGY Guernsey
GH GHA Ghana
GI GIB Gibraltar
GL GRL Greenland
GM GMB Gambia
GN GIN Guinea
GP GLP Guadeloupe
GQ GNQ Equatorial Guinea
GR GRC Greece
GT GTM Guatemala
GU GUM Guam
GW GNB Guinea-Bissau
GY GUY Guyana
HK HKG Hong Kong
HN HND Honduras
HR HRV Croatia
HT HTI Haiti
HU HUN Hungary
ID IDN Indonesia
IE IRL Ireland
IL ISR Israel
IM IMN Isle of Man
IN IND India
IQ IRQ Iraq
IR IRN Iran
IS ISL Iceland
IT ITA Italy
JE JEY Jersey
JM JAM Jamaica
JO JOR Jordan
JP JPN Japan
KE KEN Kenya
KG KGZ Kyrgyzstan
KH KHM Cambodia
KI KIR Kiribati
KM COM Comoros
KN KNA Saint Kitts and Nevis
KP PRK North Korea
KR KOR South Korea
KW KWT Kuwait
KY CYM Cayman Islands
KZ KAZ Kazakhstan
LA LAO Laos
LB LBN Lebanon
LC LCA Saint Lucia
LI LIE Liechtenstein
LK LKA Sri Lanka
LR LBR Liberia
LS LSO Lesotho
LT LTU Lithuania
LU LUX Luxembourg
LV LVA Latvia
LY LBY Libya
MA MAR Morocco
MC MCO Monaco
MD MDA Moldova
ME MNE Montenegro
MF MAF Saint Martin
MG MDG Madagascar
MH MHL Marshall Islands
MK MKD North Macedonia
ML MLI Mali
MM MMR Myanmar
MN MNG Mongolia
MO MAC Macao
MP MNP Northern Mariana Islands
MQ MTQ Martinique
MR MRT Mauritania
MS MSR Montserrat
MT MLT Malta
MU MUS Mauritius
MV MDV Maldives
MW MWI Malawi
MX MEX Mexico
MY MYS Malaysia
MZ MOZ Mozambique
NA NAM Namibia
NC NCL New Caledonia
NE NER Niger
NG NGA Nigeria
NI NIC Nicaragua
NL NLD Netherlands
NO NOR Norway
NP NPL Nepal
NR NRU Nauru
NU NIU Niue
NZ NZL New Zealand
OM OMN Oman
PA PAN Panama
PE PER Peru
PF PYF French Polynesia
PG PNG Papua New Guinea
PH PHL Philippines
PK PAK Pakistan
PL POL Poland
PM SPM Saint Pierre and Miquelon
PR PRI Puerto Rico
PS PSE Palestine
PT PRT Portugal
PW PLW Palau
PY PRY Paraguay
QA QAT Qatar
RE REU Réunion
RO ROU Romania
RS SRB Serbia
RU RUS Russia
RW RWA Rwanda
SA SAU Saudi Arabia
SB SLB Solomon Islands
SC SYC Seychelles
SD SDN Sudan
SE SWE Sweden
SG SGP Singapore
SH SHN Saint Helena
SI SVN Slovenia
SK SVK Slovakia
SL SLE Sierra Leone
SM SMR San Marino
SN SEN Senegal
SO SOM Somalia
SR SUR Suriname
SS SSD South Sudan
ST STP São Tomé and Príncipe
SV SLV El Salvador
SX SXM Sint Maarten
SY SYR Syria
SZ SWZ Eswatini
TC TCA Turks and Caicos Islands
TD TCD Chad
TG TGO Togo
TH THA Thailand
TJ TJK Tajikistan
TK TKL Tokelau
TL TLS Timor-Leste
TM TKM Turkmenistan
TN TUN Tunisia
TO TON Tonga
TR TUR Turkey
TT TTO Trinidad and Tobago
TV TUV Tuvalu
TW TWN Taiwan
TZ TZA Tanzania
UA UKR Ukraine
UG UGA Uganda
US USA United States
UY URY Uruguay
UZ UZB Uzbekistan
VA VAT Vatican City
VC VCT Saint Vincent and Grenadines
VE VEN Venezuela
VG VGB British Virgin Islands
VI VIR U.S. Virgin Islands
VN VNM Vietnam
VU VUT Vanuatu
WF WLF Wallis and Futuna
WS WSM Samoa
XK XKX Kosovo
YE YEM Yemen
YT MYT Mayotte
ZA ZAF South Africa
ZM ZMB Zambia
ZW ZWE Zimbabwe
`;
const OTHER_NAMES = {
  uk: "GB", "great britain": "GB", britain: "GB", england: "GB", scotland: "GB", wales: "GB", "england and wales": "GB", "northern ireland": "GB",
  usa: "US", "u.s": "US", "u.s.a": "US", america: "US", "united states of america": "US", holland: "NL", "the netherlands": "NL", turkiye: "TR", "czech republic": "CZ",
  "korea, rep": "KR", korea: "KR", "republic of korea": "KR", "dem. people's republic of korea": "KP", "russian federation": "RU", "viet nam": "VN", "cote d'ivoire": "CI",
  "congo, dem. rep": "CD", "dr congo": "CD", drc: "CD", "congo, rep": "CG", "congo-brazzaville": "CG", "congo-kinshasa": "CD", burma: "MM", swaziland: "SZ", "cabo verde": "CV",
  macedonia: "MK", "egypt, arab rep": "EG", "iran, islamic rep": "IR", "syrian arab republic": "SY", "venezuela, rb": "VE", "yemen, rep": "YE", "gambia, the": "GM", "bahamas, the": "BS",
  "slovak republic": "SK", "kyrgyz republic": "KG", "lao pdr": "LA", "east timor": "TL", "hong kong sar": "HK", "hong kong sar, china": "HK", "macau": "MO", "macao sar, china": "MO",
  uae: "AE", emirates: "AE", "people's republic of china": "CN", "mainland china": "CN", ksa: "SA", eire: "IE", "republic of ireland": "IE", "brunei darussalam": "BN", "west bank and gaza": "PS",
  "federal republic of germany": "DE", "south korea (republic of korea)": "KR", "micronesia, fed. sts": "FM", "st. lucia": "LC", "st. kitts and nevis": "KN", "st. vincent and the grenadines": "VC", "puerto rico (us)": "PR", "somalia, fed. rep": "SO",
};

export const plain = (text) =>
  text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[‘’]/g, "'").replace(/&/g, "and").replace(/\s+/g, " ").replace(/^the /, "").replace(/[.\s]+$/, "").trim();

const NAMES = {};
const BY_CODE = {};
for (const row of ROWS.trim().split("\n")) {
  const [two, three, ...name] = row.split(" ");
  NAMES[two] = name.join(" ");
  BY_CODE[two] = two;
  BY_CODE[three] = two;
}
const BY_NAME = new Map([...Object.entries(NAMES).map(([code, name]) => [plain(name), code]), ...Object.entries(OTHER_NAMES)]);

export const countryName = (code) => NAMES[code];

// The two-letter code for a country's name or code, or null.
export function findCountry(text) {
  const code = text.trim().toUpperCase();
  if (Object.hasOwn(BY_CODE, code)) return BY_CODE[code];
  return BY_NAME.get(plain(text)) ?? null;
}

// Every country named in a text, as two-letter codes.
export function countriesIn(text) {
  const words = ` ${plain(text.replace(/[^\p{L}\p{M}\d'’.]+/gu, " ").replace(/\.(?=\s|$)/g, " "))} `;
  return [...new Set([...BY_NAME].filter(([name]) => name.length > 3 && words.includes(` ${name} `)).map(([, code]) => code))];
}
