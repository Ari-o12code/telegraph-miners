import { badInput, notCovered, unavailable } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";

const SPOT = "api.coinbase.com";
const DAILY = "api.frankfurter.dev";
const MAX_GAP = 0.05;
const NAMES = {
  EUR: "euro,euros", GBP: "british pound,pound,pounds,pound sterling,sterling", JPY: "japanese yen,yen", CAD: "canadian dollar,canadian dollars", SEK: "swedish krona,swedish kronor,krona", CHF: "swiss franc,swiss francs", AUD: "australian dollar,australian dollars",
  NZD: "new zealand dollar", NOK: "norwegian krone", DKK: "danish krone", CNY: "chinese yuan,yuan,renminbi,rmb", INR: "indian rupee", NGN: "nigerian naira,naira", ZAR: "south african rand,rand", BRL: "brazilian real", MXN: "mexican peso",
  KRW: "south korean won,won", SGD: "singapore dollar", HKD: "hong kong dollar", TRY: "turkish lira", PLN: "polish zloty,zloty", CZK: "czech koruna", HUF: "hungarian forint", ILS: "israeli shekel", KES: "kenyan shilling", GHS: "ghanaian cedi", AED: "uae dirham", SAR: "saudi riyal", THB: "thai baht", IDR: "indonesian rupiah", PHP: "philippine peso", MYR: "malaysian ringgit",
};
const BY_NAME = new Map(Object.entries(NAMES).flatMap(([code, names]) => names.split(",").map((name) => [name, code])));
// National currencies only. The spot feed also lists coins and metals.
const MONEY = new Set(("AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNH CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD ISK "
  + "JMD JOD JPY KES KGS KHR KMF KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SEK SGD SHP SLE SOS SRD SSP STN SVC SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XOF XPF YER ZAR ZMW").split(" "));

// Codes that are also words, so they count only in capitals.
const ORDINARY = new Set("all top try cup gel mop pen sos bam mad ron".split(" "));

export function parseCurrency(text) {
  const plain = text.toUpperCase().replace(/^(?:USD|US DOLLARS?)\s*(?:\/|-|TO|IN)?\s*(?=[A-Z])/, "").trim();
  const named = BY_NAME.get(plain.toLowerCase().replace(/^the /, ""));
  if (named) return named;
  if (/^[A-Z]{3}$/.test(plain)) return plain;
  if (!/[/()-]|\S+\s+\S+\s+\S/.test(text)) throw badInput("currency must be a three-letter code, for example EUR.");
  // A pair or a sentence: the one currency in it that isn't the US dollar.
  const lower = ` ${text.toLowerCase().replace(/[^a-z]+/g, " ")} `;
  const codes = text.split(/[^A-Za-z]+/).filter((word) => MONEY.has(word.toUpperCase()) && !ORDINARY.has(word)).map((word) => word.toUpperCase());
  const names = [...BY_NAME].filter(([name]) => lower.includes(` ${name} `)).sort(([a], [b]) => b.length - a.length).slice(0, 1).map(([, code]) => code);
  const found = [...new Set(codes.length > 0 ? codes : names)].filter((code) => code !== "USD");
  if (found.length !== 1) throw badInput("Name one currency by its three-letter code, for example EUR.");
  return found[0];
}

const ask = async (host, path, name) => (await fetchJson(`https://${host}${path}`, { name, hosts: [host], timeoutMs: 6000, maxBytes: 100_000 })).data;
const settled = (result) => (result.status === "fulfilled" ? result.value : null);

// Live spot, checked against the European Central Bank's daily figure where it publishes one.
export async function loadRates() {
  const [spot, daily] = (await Promise.allSettled([ask(SPOT, "/v2/exchange-rates?currency=USD", "Coinbase"), ask(DAILY, "/v1/latest?base=USD", "Frankfurter")])).map(settled);
  if (!spot?.data?.rates && !daily?.rates) throw unavailable("Neither rate source answered. Try again shortly.");
  return { spot: spot?.data?.currency === "USD" ? spot.data.rates : null, daily: daily?.base === "USD" ? daily.rates : null, day: daily?.date ?? null, at: new Date().toISOString() };
}

const usable = (table, code) => {
  const value = Number(table && Object.hasOwn(table, code) ? table[code] : NaN);
  return Number.isFinite(value) && value > 0 ? value : null;
};

export async function rateNow({ currency }, load = loadRates) {
  const code = parseCurrency(currency);
  if (code === "USD") throw badInput("Both sides are US dollars. Name another currency, for example EUR.");
  if (!MONEY.has(code)) throw notCovered(`${code} is not a national currency I cover.`);
  const { spot, daily, day, at } = await load();
  const [live, reference] = [usable(spot, code), usable(daily, code)];
  if (live === null && reference === null) throw unavailable(`No source has a ${code} rate right now. Try again shortly.`);
  if (live !== null && reference !== null && Math.abs(live / reference - 1) > MAX_GAP) throw unavailable(`The live ${code} rate is more than 5% away from the European Central Bank's, so I can't tell which is right.`);
  const rate = Number((live ?? reference).toPrecision(8));
  return {
    currency: code, base: "USD", rate, inverse: Number((1 / rate).toPrecision(8)), daily_reference: reference, daily_reference_date: reference === null ? null : day, as_of: live === null ? day : at, source: live === null ? "European Central Bank, through Frankfurter" : "Coinbase",
    answer: `${rate} ${code} for 1 US dollar${live === null ? `, the European Central Bank's daily rate for ${day}. The live source is down` : `, Coinbase spot at ${at.slice(0, 16).replace("T", " ")} UTC${reference === null ? "" : `. The European Central Bank's rate for ${day} was ${reference}`}`}.`,
  };
}
