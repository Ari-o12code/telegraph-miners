// What OFAC's programme tags stand for.
const TAGS = {
  SDGT: "global terrorism", FTO: "foreign terrorist organisations", NPWMD: "weapons of mass destruction proliferation", SDNTK: "foreign narcotics kingpins", SDNT: "narcotics traffickers", "ILLICIT-DRUGS-EO14059": "global illicit drug trade", GLOMAG: "human rights abuse and corruption (Global Magnitsky)", MAGNIT: "Magnitsky Act",
  CYBER2: "malicious cyber activity", CYBER3: "malicious cyber activity", "CYBER4": "malicious cyber activity", TCO: "transnational criminal organisations", "ELECTION-EO13848": "foreign interference in US elections", "HOSTAGES-EO14078": "hostage-taking and wrongful detention",
  "RUSSIA-EO14024": "Russia's harmful foreign activities", "UKRAINE-EO13660": "Ukraine and Russia", "UKRAINE-EO13661": "Ukraine and Russia", "UKRAINE-EO13662": "Ukraine and Russia, sectoral", "UKRAINE-EO13685": "Crimea", "RUSSIA-EO14065": "occupied regions of Ukraine", "CAATSA - RUSSIA": "Russia, under CAATSA", "PEESA-EO14039": "Russian energy export pipelines",
  "BELARUS": "Belarus", "BELARUS-EO14038": "Belarus", IRAN: "Iran", IFSR: "Iran financial sanctions", IRGC: "Iran's Revolutionary Guard", "IRAN-EO13846": "Iran", "IRAN-EO13871": "Iran's metals sector", "IRAN-EO13876": "Iran's Supreme Leader's office", "IRAN-EO13902": "sectors of Iran's economy", "IRAN-CON-ARMS-EO": "Iran conventional arms", "IRAN-HR": "human rights abuse in Iran", "HRIT-IR": "human rights abuse through technology, Iran", "HRIT-SY": "human rights abuse through technology, Syria",
  DPRK: "North Korea", DPRK2: "North Korea", DPRK3: "North Korea", DPRK4: "North Korea", "DPRK-NKSPEA": "North Korea", SYRIA: "Syria", "PAARSSR-EO13894": "Syria", CUBA: "Cuba", VENEZUELA: "Venezuela", "VENEZUELA-EO13692": "Venezuela", "VENEZUELA-EO13850": "Venezuela", "VENEZUELA-EO13884": "Venezuela", NICARAGUA: "Nicaragua", "NICARAGUA-NHRAA": "Nicaragua",
  "BURMA-EO14014": "Burma", "HK-EO13936": "Hong Kong", "NS-CMIC-EO13959": "Chinese military-industrial complex companies", "NS-PLC": "Palestinian Legislative Council", LEBANON: "Lebanon", LIBYA2: "Libya", LIBYA3: "Libya", IRAQ2: "Iraq", IRAQ3: "Iraq", YEMEN: "Yemen", SOMALIA: "Somalia", "SOUTH SUDAN": "South Sudan", DARFUR: "Darfur", "SUDAN-EO14098": "Sudan", DRCONGO: "Democratic Republic of the Congo", CAR: "Central African Republic", MALI: "Mali", "ETHIOPIA-EO14046": "Ethiopia", BALKANS: "the Western Balkans", "BALKANS-EO14033": "the Western Balkans", ZIMBABWE: "Zimbabwe",
};
const KNOWN = Object.keys(TAGS).sort((a, b) => b.length - a.length);

export const explain = (programme) => {
  const meanings = [...new Set(programme.split(", ").map((tag) => TAGS[tag]).filter(Boolean))];
  return meanings.length > 0 ? `${programme}, which covers ${meanings.join("; ")}` : programme;
};

// Tags written in a question. Plain country words don't count, since people use those for the country.
export function tagsIn(text) {
  let rest = text;
  return KNOWN.filter((tag) => /\d|-|^(?:SDGT|SDNTK?|NPWMD|FTO|IFSR|IRGC|DPRK|GLOMAG|MAGNIT|TCO)$/.test(tag)).filter((tag) => {
    const found = new RegExp(`(?<![A-Za-z0-9-])${tag.replace(/[-]/g, "[- ]?")}(?![A-Za-z0-9]|-[A-Z0-9])`).test(rest);
    if (found) rest = rest.replace(new RegExp(tag.replace(/[-]/g, "[- ]?"), "g"), " ");
    return found;
  });
}
