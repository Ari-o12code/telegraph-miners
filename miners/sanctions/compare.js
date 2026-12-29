// Weigh the details a question gives against the ones on a listed entry.
import { countriesIn, countryName } from "../../lib/countries.js";
import { findDates } from "../../lib/dates.js";

const BORN = /\b(?:born|dob|d\.o\.b\.?|date of birth|birth ?date|birth year|year of birth)\b/i;
const FROM = /\b(?:nationals?|nationality|citizens?|citizenship|passport|flag(?:ged)?|registered in|based in|from|incorporated in|headquartered in|located in)\b/i;
const KIND = { person: /\b(?:individual|person|man|woman|mr|mrs|ms|politician|businessman|student|nurse|teacher|doctor|engineer)\b/i, ship: /\b(?:vessel|ship|tanker|cargo|m\/?[vt]|imo|bulk carrier)\b/i, body: /\b(?:company|firm|corporation|bank|entity|organi[sz]ation|business)\b/i };
const PEOPLES = { russian: "Russia", iranian: "Iran", chinese: "China", syrian: "Syria", iraqi: "Iraq", lebanese: "Lebanon", ukrainian: "Ukraine", belarusian: "Belarus", turkish: "Turkey", cuban: "Cuba", venezuelan: "Venezuela", mexican: "Mexico", colombian: "Colombia", pakistani: "Pakistan", afghan: "Afghanistan", yemeni: "Yemen", libyan: "Libya", sudanese: "Sudan", somali: "Somalia", nigerian: "Nigeria", indian: "India", german: "Germany", french: "France", spanish: "Spain", italian: "Italy", greek: "Greece", dutch: "Netherlands", swedish: "Sweden", serbian: "Serbia", israeli: "Israel", egyptian: "Egypt", saudi: "Saudi Arabia", emirati: "United Arab Emirates", "north korean": "North Korea", burmese: "Myanmar", brazilian: "Brazil", japanese: "Japan", vietnamese: "Vietnam", malaysian: "Malaysia", kenyan: "Kenya", "south african": "South Africa", argentine: "Argentina", canadian: "Canada", australian: "Australia", british: "United Kingdom", american: "United States", polish: "Poland", swiss: "Switzerland", austrian: "Austria" };
const PEOPLE = new RegExp(`\\b(${Object.keys(PEOPLES).join("|")})\\b(?=[- ](?:national|citizen|politician|businessman|company|bank|vessel|ship|tanker|flag|man|woman|passport|firm|student|teacher|nurse|doctor|engineer|oligarch|general|official|person|individual))`, "gi");
const list = (values) => values.join(" and ");

export function givenIn(text) {
  const birth = text.slice(Math.max(0, text.search(BORN)));
  const said = BORN.test(text) ? birth.slice(0, 60) : "";
  const { dates } = findDates(said, () => 0);
  return {
    birthDate: dates[0] ?? null,
    birthYear: dates[0]?.slice(0, 4) ?? said.match(/\b(1[89]\d\d|20[01]\d)\b/)?.[1] ?? null,
    imo: text.match(/\bIMO\D{0,12}(\d{7})(?!\d)/i)?.[1] ?? null,
    countries: FROM.test(text) || text.match(PEOPLE) ? countriesIn((FROM.test(text) ? text : (text.match(PEOPLE) ?? []).join(" ")).replace(PEOPLE, (word) => PEOPLES[word.toLowerCase()]).replace(/\b(?:us|u\.s\.|uk|united (?:states|kingdom)|canadian|canada)\b(?=[^.?]{0,25}(?:list|sanction|treasury|ofac|consolidated))/gi, " ")) : [],
    kinds: Object.keys(KIND).filter((kind) => KIND[kind].test(text)),
  };
}

const MONTHS = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
function birthsOf(entry, detail) {
  const full = [...detail.matchAll(/\b(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})\b/g)].map(([, d, m, y]) => (MONTHS[m.toLowerCase()] ? `${y}-${MONTHS[m.toLowerCase()]}-${d.padStart(2, "0")}` : null)).concat([...detail.matchAll(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g)].map(([, d, m, y]) => `${y}-${m}-${d}`)).filter(Boolean);
  const years = [...detail.matchAll(/DOB:? (?:circa )?(?:\d{1,2} )?(?:[A-Z][a-z]{2} )?(\d{4})(?: to (?:\d{1,2} )?(?:[A-Z][a-z]{2} )?(\d{4}))?/g)].flatMap(([, a, b]) => (b ? Array.from({ length: Math.min(30, b - a + 1) }, (_, i) => String(Number(a) + i)) : [a]));
  return { full: /DOB/.test(detail) ? full : [], years: [...new Set([entry.born, ...years].filter(Boolean))] };
}

// What agrees and what differs. Only details that both sides give count.
export function weigh(entry, detail, given) {
  const agree = [];
  const differ = [];
  if (entry.kind === "person" && given.birthYear) {
    const { full, years } = birthsOf(entry, detail);
    if (given.birthDate && full.length > 0) (full.includes(given.birthDate) ? agree : differ).push({ what: "birth date", given: given.birthDate, listed: full.slice(0, 3).join(" or ") });
    else if (years.length > 0) (years.includes(given.birthYear) ? agree : differ).push({ what: "birth year", given: given.birthYear, listed: years.slice(0, 3).join(" or ") });
  }
  if (given.imo) {
    const imo = detail.match(/\bIMO:? (\d{7})/)?.[1];
    if (imo) (imo === given.imo ? agree : differ).push({ what: "IMO number", given: given.imo, listed: imo });
  }
  if (given.countries.length > 0) {
    const told = [...detail.matchAll(/(?:nationality|citizen|Flag):? ([^;.(]{3,60})/g)].map(([, text]) => text).join(" , ");
    const listed = countriesIn(told);
    if (listed.length > 0) (listed.some((code) => given.countries.includes(code)) ? agree : differ).push({ what: entry.kind === "ship" ? "flag" : "nationality", given: list(given.countries.map(countryName)), listed: list(listed.map(countryName)) });
  }
  const [kind] = given.kinds.length === 1 ? given.kinds : [];
  if (kind && kind !== entry.kind && !(kind === "body" && entry.kind === "ship") && entry.kind !== "aircraft") differ.push({ what: "kind", given: { person: "a person", ship: "a ship", body: "an organisation" }[kind], listed: { person: "a person", ship: "a ship", body: "an organisation" }[entry.kind] });
  return { agree, differ };
}

const NAME = "[\"“'‘]?([^\"”?]{3,90}?)[\"”'’]?";
const SAME = "(?:the )?same(?: (?:person|individual|entity|company|party|vessel|ship|organi[sz]ation|bank|group|man|woman|firm|one))?";
const PAIRS = [
  new RegExp(`\\b(?:is|was|does|could|might|would|whether|if)\\s+(?:the )?${NAME}\\s+(?:is |be |refers? to |actually |really )*${SAME}\\s+as\\s+(?:the )?${NAME}\\s*(?:[?.;]|,? (?:on|in|who|which|that|listed|designated|under)\\b|$)`, "i"),
  new RegExp(`\\b(?:are|do|whether|if)\\s+(?:the )?${NAME}\\s+and\\s+(?:the )?${NAME}\\s+(?:are |refer to |both |actually |really )*${SAME}\\b`, "i"),
  new RegExp(`\\b(?:is|was|whether|if)\\s+(?:the )?${NAME}\\s+(?:is )?(?:an? )?(?:alias|aka|a\\.k\\.a\\.|other name|former name|alternative name|spelling)\\s+(?:of|for)\\s+(?:the )?${NAME}\\s*(?:[?.;]|,? (?:on|in|who|which|that|listed|designated|under)\\b|$)`, "i"),
];

// Two parties a question asks to tell apart, or null.
export function pairIn(text) {
  for (const pattern of PAIRS) {
    const [, one, two] = text.match(pattern) ?? [];
    if (one && two) return [one, two];
  }
  return null;
}
