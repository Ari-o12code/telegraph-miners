import { fetchJson } from "../../lib/upstream.js";

const text = (value) => (typeof value === "string" ? value.replace(/[\u0000-\u001f<>]+/g, " ").trim().slice(0, 100) || null : null);
const place = (latitude, longitude) => {
  const [lat, lon] = [Number(latitude), Number(longitude)];
  return latitude !== null && latitude !== "" && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0) ? { lat, lon } : { lat: null, lon: null };
};
// Numbers from 64496 to 65551 and from 4200000000 are private or reserved, so they name nobody.
const autonomous = (value) => {
  const number = Number(String(value ?? "").match(/^(?:AS)?(\d{1,10})\b/i)?.[1]);
  return number > 0 && !(number >= 64_496 && number <= 65_551) && number < 4_200_000_000 ? number : null;
};
const owner = (value) => {
  const name = text(String(value ?? "").replace(/^AS\d+\s+/i, ""));
  return name && !/^(?:unknown|none|-)$/i.test(name) ? name : null;
};

// Each database, how to ask it, how to read it, and how far its city is trusted.
const SOURCES = [
  { name: "IPinfo", weight: 1.5, url: (ip) => `https://ipinfo.io/${ip}/json`, read: (d) => d.country && { code: d.country, region: text(d.region), city: text(d.city), ...place(...(d.loc ?? "").split(",").concat("", "").slice(0, 2)), zone: text(d.timezone), asn: autonomous(d.org), isp: owner(d.org), anycast: d.anycast === true, hostname: text(d.hostname) } },
  { name: "ipapi.is", weight: 1.1, url: (ip) => `https://api.ipapi.is/?q=${ip}`, read: (d) => d.country && { country: d.country, region: text(d.region), city: text(d.city), ...place(d.lat, d.lon), zone: text(d.timezone), asn: autonomous(d.asn), isp: owner(d.asn), hostname: text(d.hostname) } },
  { name: "ipwho.is", weight: 1, url: (ip) => `https://ipwho.is/${ip}`, read: (d) => d.success && { code: d.country_code, region: text(d.region), city: text(d.city), ...place(d.latitude, d.longitude), zone: text(d.timezone?.id), asn: autonomous(d.connection?.asn), isp: owner(d.connection?.isp), kind: text(d.connection?.type) } },
  { name: "DB-IP", weight: 1, url: (ip) => `https://free.freeipapi.com/api/json/${ip}`, read: (d) => d.countryCode && d.countryCode !== "-" && { code: d.countryCode, region: text(d.regionName), city: text(d.cityName), ...place(d.latitude, d.longitude), asn: autonomous(d.asn), isp: owner(d.asnOrganization) } },
  { name: "GeoLite", weight: 0.9, url: (ip) => `https://get.geojs.io/v1/ip/geo/${ip}.json`, read: (d) => (d.country_code || d.asn) && { code: d.country_code, region: text(d.region), city: text(d.city), ...(d.city ? place(d.latitude, d.longitude) : { lat: null, lon: null }), zone: text(d.timezone), asn: autonomous(d.asn), isp: owner(d.organization_name) } },
  { name: "country.is", weight: 0.5, url: (ip) => `https://api.country.is/${ip}`, read: (d) => d.country && { code: d.country, region: null, city: null, lat: null, lon: null } },
];

export async function askAll(ip) {
  const answers = await Promise.all(SOURCES.map(async ({ name, weight, url, read }) => {
    const { data } = await fetchJson(url(encodeURIComponent(ip)), { hosts: [new URL(url("x")).hostname], name, timeoutMs: 6000, maxBytes: 20_000 });
    const found = data && read(data);
    return found ? { name, weight, ...found } : null;
  }).map((step) => step.catch(() => null)));
  return answers.filter(Boolean);
}
