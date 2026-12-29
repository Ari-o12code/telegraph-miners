import { countriesIn, countryName, findCountry } from "../../lib/countries.js";
import { badInput, notFound, unavailable } from "../../lib/errors.js";
import { findTarget } from "../../lib/probe.js";
import { isIpv4, isPublicAddress } from "../domain/names.js";
import { askAll } from "./sources.js";

const V4 = /(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w]|\.\d)/g;
const V6 = /(?<![\w:.])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?![\w:.])/gi;
const NEAR_KM = 60;
const plain = (value) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const list = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

const RESERVED = [
  [/^10\.|^192\.168\.|^172\.(?:1[6-9]|2\d|3[01])\./, "a private address, used inside home and office networks"], [/^127\.|^::1$/, "the loopback address, which always means the machine itself"], [/^169\.254\.|^fe[89ab]/i, "a link-local address, used only on one network"],
  [/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, "a shared address that internet providers use inside their own networks"], [/^(?:192\.0\.2|198\.51\.100|203\.0\.113)\.|^2001:0?db8:/i, "an address set aside for examples in documents"], [/^(?:22[4-9]|23\d)\.|^ff/i, "a multicast address"], [/^f[cd]/i, "a private IPv6 address"],
];

function distance(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h));
}

// The value with the most weight behind it.
function vote(answers, value) {
  const totals = new Map();
  for (const answer of answers) {
    const said = value(answer);
    if (said) totals.set(said, (totals.get(said) ?? 0) + answer.weight);
  }
  return [...totals].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

// Databases that put an address in one area back each other, even under different town names.
export function settle(answers) {
  const withCode = answers.map((answer) => ({ ...answer, code: answer.code ?? findCountry(answer.country ?? "") }));
  const code = vote(withCode, (answer) => answer.code);
  const inside = withCode.filter((answer) => answer.code === code);
  const towns = inside.filter(({ city, lat }) => city && lat !== null);
  const support = (one) => towns.filter((other) => distance(one, other) <= NEAR_KM).reduce((sum, { weight }) => sum + weight, 0);
  const best = [...towns].sort((a, b) => support(b) - support(a) || b.weight - a.weight)[0] ?? inside.find(({ city }) => city) ?? inside[0];
  const near = best?.lat != null ? towns.filter((other) => distance(best, other) <= NEAR_KM) : [];
  const city = vote(near, (answer) => answer.city) ?? best?.city ?? null;
  const chosen = near.find((answer) => answer.city === city) ?? best;
  return {
    code, city, region: chosen?.region ?? null, latitude: chosen?.lat ?? null, longitude: chosen?.lon ?? null, timezone: chosen?.zone ?? vote(near.length ? near : inside, (answer) => answer.zone),
    asn: vote(withCode, (answer) => answer.asn), isp: withCode.find(({ asn, isp }) => isp && asn === vote(withCode, (answer) => answer.asn))?.isp ?? vote(withCode, (answer) => answer.isp),
    anycast: withCode.some(({ anycast }) => anycast), hosting: withCode.some(({ kind }) => kind === "hosting"), hostname: withCode.find(({ hostname }) => hostname)?.hostname ?? null,
    others: [...new Set(towns.filter((other) => !near.includes(other)).map((other) => other.city))], sources: withCode.map(({ name }) => name), split: withCode.some((answer) => answer.code && answer.code !== code),
  };
}

async function hostAddress(host) {
  const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(5000) }).catch(() => null);
  const { Answer = [] } = (await response?.json().catch(() => null)) ?? {};
  return Answer.find(({ type, data }) => type === 1 && isIpv4(data))?.data ?? null;
}

const the = (name) => (/^(?:United|Netherlands|Philippines|Bahamas|Gambia|Maldives|Czech Republic|Dominican Republic)/.test(name) ? `the ${name}` : name);
const where = ({ code, region, city }) => [city, region && region !== city ? region : null, code ? the(countryName(code) ?? code) : null].filter(Boolean).join(", ");

// Yes or no, when the question names a place.
export function opening(question, found, answers) {
  if (!/^\W*(?:is|are|does|do|was|can)\b|[.!?,:]\s*(?:is|does)\b/i.test(question)) return "";
  const named = countriesIn(question);
  if (named.length === 1) return named[0] === found.code ? "Yes, " : "No, ";
  if (named.length > 1) return "";
  const asked = ` ${plain(question)} `;
  const says = (value) => value && plain(value).length > 2 && asked.includes(` ${plain(value)} `);
  if (says(found.city) || says(found.region) || says(found.isp?.split(/[\s,]/)[0])) return "Yes, ";
  if (/\banycast\b/i.test(question)) return found.anycast ? "Yes, " : "";
  if (/\b(?:data ?cent(?:er|re)|hosting|cloud)\b/i.test(question)) return found.hosting ? "Yes, " : "No, ";
  return answers.some(({ city }) => says(city)) ? "Possibly, though most databases say otherwise: " : "";
}

async function locateOne(ip, files) {
  if (!isPublicAddress(ip)) {
    const why = RESERVED.find(([pattern]) => pattern.test(ip))?.[1] ?? "a reserved address that isn't used on the public internet";
    return { ip, reserved: true, answer: `${ip} has no location: it is ${why}.` };
  }
  let answers = await askAll(ip, files);
  if (!settle(answers).code) answers = await askAll(ip, files);
  if (!answers.length) throw unavailable("The location databases didn't answer. Try again shortly.");
  const found = settle(answers);
  if (!found.code) throw answers.length > 2 ? notFound(`No database gives a location for ${ip}.`) : unavailable("The location databases didn't answer. Try again shortly.");
  return { ip, found, answers };
}

function describe({ ip, found, answers }, question) {
  const town = found.city ? ` near ${[found.city, found.region !== found.city ? found.region : null].filter(Boolean).join(", ")}` : "";
  const lead = opening(question, found, answers);
  const country = the(countryName(found.code) ?? found.code);
  const network = found.isp ? ` The network is ${found.isp.replace(/\.$/, "")}${found.asn ? ` (AS${found.asn})` : ""}.` : "";
  const spot = found.latitude !== null ? ` Coordinates: ${found.latitude.toFixed(4)}, ${found.longitude.toFixed(4)}.` : "";
  const zone = found.timezone ? ` Time zone: ${found.timezone}.` : "";
  const any = found.anycast ? " It is an anycast address, so many cities answer for it and this is its registered place." : "";
  const doubt = !found.anycast && found.others.length ? ` Other databases put it near ${list(found.others.slice(0, 2))}.` : "";
  return `${lead}${ip} is in ${country}${town ? `,${town}` : ""}.${network}${spot}${zone}${any}${doubt}`;
}

export async function locate({ ip, question = "" }, files) {
  const text = `${ip}\n${question}`;
  const wanted = [...new Set([...(text.match(V4) ?? []), ...(text.match(V6) ?? [])].map((address) => address.toLowerCase()))].filter((address) => (address.includes(":") ? /[0-9a-f]/.test(address) && address.length > 2 : true));
  const bad = wanted.find((address) => !address.includes(":") && !isIpv4(address));
  const good = wanted.filter((address) => address !== bad).slice(0, 3);
  let host = null;
  if (!good.length) {
    if (bad) throw badInput(`${bad} is not a valid IP address: each part of an IPv4 address runs from 0 to 255.`);
    host = findTarget(text)?.hostname ?? null;
    const address = host && (await hostAddress(host));
    if (!address) throw badInput(host ? `${host} has no IPv4 address in DNS.` : "Send an IP address, such as 8.8.8.8.");
    good.push(address);
  }
  const results = await Promise.all(good.map((address) => locateOne(address, files)));
  const [first] = results;
  const shown = first.found;
  const body = {
    ip: first.ip, country: shown ? countryName(shown.code) ?? shown.code : null, country_code: shown?.code ?? null, region: shown?.region ?? null, city: shown?.city ?? null, latitude: shown?.latitude ?? null, longitude: shown?.longitude ?? null,
    isp: shown?.isp ?? null, asn: shown?.asn ?? null, timezone: shown?.timezone ?? null, anycast: shown?.anycast ?? null, hosting: shown?.hosting ?? null, hostname: shown?.hostname ?? null, sources: shown?.sources ?? [],
  };
  if (results.length === 1) return { ...body, answer: `${host ? `${host} resolves to ${first.ip}. ` : ""}${first.answer ?? describe(first, host ? "" : question)}` };
  const located = results.filter(({ found }) => found);
  const same = located.length === results.length && new Set(located.map(({ found }) => found.code)).size === 1;
  const lead = /\bsame (?:country|place|location)\b/i.test(question) ? (same ? "Yes. " : "No. ") : "";
  return { ...body, answer: `${lead}${results.map((one) => one.answer?.replace(/\.$/, "") ?? `${one.ip} is in ${where(one.found)} (${one.found.isp ?? "network unknown"})`).join("; ")}.` };
}
