// Currency codes with their names, and how people write them in a sentence.
const NAMES = [
  "AED:united arab emirates dirham|AFN:afghan afghani|ALL:albanian lek|AMD:armenian dram|ANG:netherlands antillean guilder|AOA:angolan kwanza",
  "ARS:argentine peso|AUD:australian dollar|AWG:aruban florin|AZN:azerbaijani manat|BAM:bosnia-herzegovina convertible mark|BBD:barbadian dollar",
  "BDT:bangladeshi taka|BGN:bulgarian lev|BHD:bahraini dinar|BIF:burundian franc|BMD:bermudan dollar|BND:brunei dollar|BOB:bolivian boliviano",
  "BRL:brazilian real|BSD:bahamian dollar|BTN:bhutanese ngultrum|BWP:botswanan pula|BYN:belarusian ruble|BZD:belize dollar|CAD:canadian dollar",
  "CDF:congolese franc|CHF:swiss franc|CLP:chilean peso|CNH:chinese yuan offshore|CNY:chinese yuan|COP:colombian peso|CRC:costa rican colon",
  "CUP:cuban peso|CVE:cape verdean escudo|CZK:czech koruna|DJF:djiboutian franc|DKK:danish krone|DOP:dominican peso|DZD:algerian dinar|EGP:egyptian pound",
  "ERN:eritrean nakfa|ETB:ethiopian birr|EUR:euro|FJD:fijian dollar|FKP:falkland islands pound|GBP:british pound|GEL:georgian lari|GHS:ghanaian cedi",
  "GIP:gibraltar pound|GMD:gambian dalasi|GNF:guinean franc|GTQ:guatemalan quetzal|GYD:guyanaese dollar|HKD:hong kong dollar|HNL:honduran lempira",
  "HTG:haitian gourde|HUF:hungarian forint|IDR:indonesian rupiah|ILS:israeli new shekel|INR:indian rupee|IQD:iraqi dinar|ISK:icelandic krona",
  "JMD:jamaican dollar|JOD:jordanian dinar|JPY:japanese yen|KES:kenyan shilling|KGS:kyrgyz som|KHR:cambodian riel|KMF:comorian franc|KRW:south korean won",
  "KWD:kuwaiti dinar|KYD:cayman islands dollar|KZT:kazakhstani tenge|LAK:laotian kip|LBP:lebanese pound|LKR:sri lankan rupee|LRD:liberian dollar",
  "LSL:lesotho loti|LYD:libyan dinar|MAD:moroccan dirham|MDL:moldovan leu|MGA:malagasy ariary|MKD:macedonian denar|MMK:myanmar kyat|MNT:mongolian tugrik",
  "MOP:macanese pataca|MRU:mauritanian ouguiya|MUR:mauritian rupee|MVR:maldivian rufiyaa|MWK:malawian kwacha|MXN:mexican peso|MYR:malaysian ringgit",
  "MZN:mozambican metical|NAD:namibian dollar|NGN:nigerian naira|NIO:nicaraguan cordoba|NOK:norwegian krone|NPR:nepalese rupee|NZD:new zealand dollar",
  "OMR:omani rial|PAB:panamanian balboa|PEN:peruvian sol|PGK:papua new guinean kina|PHP:philippine peso|PKR:pakistani rupee|PLN:polish zloty",
  "PYG:paraguayan guarani|QAR:qatari riyal|RON:romanian leu|RSD:serbian dinar|RUB:russian ruble|RWF:rwandan franc|SAR:saudi riyal",
  "SBD:solomon islands dollar|SCR:seychellois rupee|SEK:swedish krona|SGD:singapore dollar|SHP:st helena pound|SLE:sierra leonean leone",
  "SOS:somali shilling|SRD:surinamese dollar|SSP:south sudanese pound|STN:sao tome and principe dobra|SVC:salvadoran colon|SZL:swazi lilangeni",
  "THB:thai baht|TJS:tajikistani somoni|TMT:turkmenistani manat|TND:tunisian dinar|TOP:tongan paanga|TRY:turkish lira|TTD:trinidad and tobago dollar",
  "TWD:new taiwan dollar|TZS:tanzanian shilling|UAH:ukrainian hryvnia|UGX:ugandan shilling|USD:us dollar|UYU:uruguayan peso|UZS:uzbekistani som",
  "VES:venezuelan bolivar|VND:vietnamese dong|VUV:vanuatu vatu|WST:samoan tala|XAF:central african cfa franc|XCD:east caribbean dollar",
  "XOF:west african cfa franc|XPF:cfp franc|YER:yemeni rial|ZAR:south african rand|ZMW:zambian kwacha|IRR:iranian rial|SDG:sudanese pound",
  "SYP:syrian pound|ZWG:zimbabwe gold|KPW:north korean won",
].join("|");
const COINS = "BTC:bitcoin|ETH:ethereum|ETH:ether|SOL:solana|USDC:usd coin|USDT:tether|XRP:ripple|BNB:binance coin|ADA:cardano|DOGE:dogecoin|LTC:litecoin|DOT:polkadot|AVAX:avalanche|LINK:chainlink|TRX:tron|BCH:bitcoin cash|DAI:dai|XLM:stellar|SHIB:shiba inu";
// Short names people use for one currency. A bare peso, dinar, krone or shilling could be several, so those aren't here.
const SHORT = "USD:dollar|USD:american dollar|USD:united states dollar|USD:us dollar|USD:greenback|GBP:pound sterling|GBP:sterling|GBP:pound|GBP:uk pound|GBP:great british pound|JPY:yen|CNY:yuan|CNY:renminbi|CNY:rmb|CNY:yuan renminbi|CNY:chinese renminbi|INR:rupee|KRW:won|KRW:korean won|NGN:naira|GHS:cedi|ZAR:rand|BRL:real|BRL:reais|RUB:ruble|RUB:rouble|RUB:russian rouble|TRY:lira|TRY:turkish lire|THB:baht|VND:dong|MYR:ringgit|PLN:zloty|PLN:zlotych|HUF:forint|UAH:hryvnia|IDR:rupiah|ILS:shekel|ILS:israeli shekel|SAR:riyal|AED:dirham|AED:uae dirham|AED:emirati dirham|SEK:krona|SEK:kronor|SEK:swedish kronor|SEK:swedish crown|NOK:norwegian kroner|DKK:danish kroner|ISK:icelandic kronur|CZK:koruna|CZK:czech crown|CHF:swissie|TWD:taiwan dollar|TWD:taiwanese dollar|XOF:cfa franc|XOF:west african franc|XAF:central african franc|KZT:tenge|KZT:kazakh tenge|BWP:pula|ETB:birr|ZMW:kwacha|PEN:sol peruano|PEN:peruvian nuevo sol|VES:bolivar|BMD:bermudian dollar|GYD:guyanese dollar|LAK:lao kip|SZL:swazi emalangeni|TTD:trinidad dollar|BAM:bosnian mark|ZWG:zig";
const SIGNS = { "US$": "USD", "CA$": "CAD", "C$": "CAD", "AU$": "AUD", "A$": "AUD", "NZ$": "NZD", "HK$": "HKD", "S$": "SGD", "R$": "BRL", "NT$": "TWD", "MX$": "MXN", $: "USD", "€": "EUR", "£": "GBP", "¥": "JPY", "₹": "INR", "₦": "NGN", "₩": "KRW", "₺": "TRY", "₽": "RUB", "₴": "UAH", "₪": "ILS", "฿": "THB", "₫": "VND", "₱": "PHP", "₵": "GHS", "₿": "BTC", "Ξ": "ETH" };
const OTHER_CODES = { RMB: "CNY", NIS: "ILS", UKP: "GBP", XBT: "BTC", CNH: "CNY" };
// Codes that are also words or other things, so they count only in capitals.
const ORDINARY = new Set("all top try cup gel mop pen sos bam mad ron cop dot link sol ada".split(" "));

const pairs = (text) => text.split("|").map((row) => [row.slice(0, row.indexOf(":")), row.slice(row.indexOf(":") + 1)]);
const COUNTRY = pairs(NAMES);
const COIN = pairs(COINS);
export const COIN_CODES = new Set(COIN.map(([code]) => code));
export const CODES = new Set([...COUNTRY.map(([code]) => code), ...COIN_CODES]);
const label = new Map([...COIN, ...COUNTRY].reverse());
export const nameOf = (code) => label.get(code) ?? code;

const plural = (name) => name.replace(/(dollar|pound|euro|peso|franc|rupee|dinar|dirham|shilling|yen|ruble|rouble|riyal|rial|shekel|crown|rand|lira|real|naira|cedi|baht|rupiah|forint|bitcoin|ether|coin|leu|lek|lev|kwacha|manat|mark)$/, "$1s?");
const words = [...COUNTRY, ...COIN, ...pairs(SHORT)].sort((a, b) => b[1].length - a[1].length);
const BY_NAME = words.map(([code, name]) => [code, new RegExp(`(?<![a-z])${plural(name).replaceAll(" ", "[ -]")}(?![a-z])`, "g")]);
const SIGN = new RegExp(Object.keys(SIGNS).sort((a, b) => b.length - a.length).map((sign) => sign.replace(/\$/g, "\\$")).join("|"), "g");

// Every currency a text mentions, with where it starts and ends, in the order written.
export function mentions(text) {
  const found = [];
  let rest = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC");
  const take = (pattern, read) => {
    rest = rest.replace(pattern, (word, ...parts) => {
      const code = read(word);
      if (!code) return word;
      const at = parts.find((part) => typeof part === "number");
      found.push({ code, at, end: at + word.length });
      return "#".repeat(word.length);
    });
  };
  take(SIGN, (sign) => SIGNS[sign]);
  take(/(?<![A-Za-z])[A-Za-z]{3,4}(?![A-Za-z])/g, (word) => {
    const code = OTHER_CODES[word.toUpperCase()] ?? word.toUpperCase();
    return CODES.has(code) && !ORDINARY.has(word) ? code : null;
  });
  rest = rest.toLowerCase();
  for (const [code, pattern] of BY_NAME) take(pattern, () => code);
  return found.sort((a, b) => a.at - b.at);
}
