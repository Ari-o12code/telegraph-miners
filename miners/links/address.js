import { isIpv4 } from "../domain/names.js";
import { BRANDS, OPEN_HOSTS } from "./brands.js";

const SECOND = /^(?:co|com|org|net|gov|ac|edu|gob|or|ne|go)$/;
const PROGRAM = /\.(?:exe|scr|msi|apk|bat|cmd|ps1|vbs|jar|hta|dmg|pkg|iso|lnk|docm|xlsm)$/i;
const BAIT = /log-?in|sign-?in|secur|verif|account|update|confirm|support|billing|invoice|wallet|bonus|claim|gift|reward|airdrop|prize|unlock|suspend|recover|password|refund|authenticat|validat|auth\b|connect|helpdesk|customer|deliver|parcel|payment|restore/i;
const LOOKS = { "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "х": "x", "у": "y", "і": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "ɡ": "g", "ո": "n", "ս": "u", "ν": "v", "ο": "o", "α": "a", "ı": "i", "ł": "l", "é": "e", "è": "e", "á": "a", "à": "a", "ö": "o", "ó": "o", "ü": "u", "í": "i" };

// The part of a host name that somebody registered.
export function registered(host) {
  const labels = host.split(".");
  const size = labels.length > 2 && labels.at(-1).length === 2 && SECOND.test(labels.at(-2)) ? 3 : 2;
  return labels.slice(-size).join(".");
}

// Decode one xn-- label, as RFC 3492 sets out.
export function unpunycode(label) {
  if (!label.startsWith("xn--")) return label;
  const text = label.slice(4);
  const cut = text.lastIndexOf("-");
  const out = cut > 0 ? [...text.slice(0, cut)] : [];
  let [n, i, bias, at] = [128, 0, 72, cut > 0 ? cut + 1 : 0];
  while (at < text.length) {
    const start = i;
    for (let weight = 1, k = 36; ; k += 36) {
      const digit = "abcdefghijklmnopqrstuvwxyz0123456789".indexOf(text[at++]);
      if (digit < 0) return label;
      i += digit * weight;
      const limit = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias;
      if (digit < limit) break;
      weight *= 36 - limit;
    }
    const size = out.length + 1;
    let delta = start === 0 ? Math.floor((i - start) / 700) : (i - start) >> 1;
    delta += Math.floor(delta / size);
    let k = 0;
    for (; delta > 455; k += 36) delta = Math.floor(delta / 35);
    bias = k + Math.floor((36 * delta) / (delta + 38));
    n += Math.floor(i / size);
    i %= size;
    if (n > 0x10ffff) return label;
    out.splice(i++, 0, String.fromCodePoint(n));
  }
  return out.join("");
}

const plain = (text) => [...text].map((letter) => LOOKS[letter] ?? letter).join("");
const undigit = (text) => text.replace(/0/g, "o").replace(/1/g, "l").replace(/3/g, "e").replace(/4/g, "a").replace(/5/g, "s").replace(/7/g, "t").replace(/rn/g, "m").replace(/vv/g, "w");

// Whether one added, dropped, changed or swapped letter turns one word into the other.
export function oneApart(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < Math.min(a.length, b.length) && a[i] === b[i]) i += 1;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

const owns = (brand, host) => brand.domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
export const ownerOf = (host) => (OPEN_HOSTS.has(registered(host)) || OPEN_HOSTS.has(host) ? null : BRANDS.find((brand) => owns(brand, host)) ?? null);
const titled = (name) => name[0].toUpperCase() + name.slice(1);

// The well-known name a host borrows, and how, or null.
function borrowed(host, path) {
  const open = OPEN_HOSTS.has(registered(host));
  const site = open ? host.slice(0, -registered(host).length - 1) : host;
  const labels = host.split(".").map(unpunycode);
  const shown = labels.join(".");
  const main = (open ? site.split(".").at(-1) : registered(host).split(".")[0]) ?? "";
  const word = unpunycode(main);
  for (const brand of BRANDS) {
    if (!open && owns(brand, host)) return null;
    const real = brand.domains[0];
    if (brand.domains.some((domain) => `.${site}.`.includes(`.${domain}.`))) return { real, how: `puts ${real} at the front, but the site belongs to ${registered(host)}` };
  }
  const parts = site.split(".").map(unpunycode).flatMap((label) => [label, ...label.split("-")]).filter(Boolean);
  const bait = BAIT.test(site) || BAIT.test(path);
  for (const brand of BRANDS) {
    const real = brand.domains[0];
    const spelt = parts.find((part) => part !== brand.name && brand.name.length > 3 && (plain(part) === brand.name || undigit(plain(part)) === brand.name || undigit(plain(part)) === undigit(brand.name)));
    if (spelt) return { real, how: `spells ${titled(brand.name)} with look-alike characters (${shown})` };
    if (brand.name.length > 5 && !brand.everyday && oneApart(word, brand.name)) return { real, how: `is one letter away from ${real}` };
    const inside = parts.includes(brand.name) || (brand.name.length > 5 && !brand.everyday && parts.some((part) => part.includes(brand.name)));
    if (inside && (bait || open)) return { real, how: `uses the name ${titled(brand.name)}${bait ? " with a word like login, verify or claim" : " on a host where anyone can publish"}, but isn't ${real}` };
  }
  return null;
}

// What the address itself gives away. "bad" decides the verdict, "notes" only go with it.
export function readAddress(url) {
  const host = url.hostname;
  const bad = [];
  const notes = [];
  const lookalike = isIpv4(host) ? null : borrowed(host, `${url.pathname}${url.search}`);
  if (lookalike) bad.push(`the address ${lookalike.how}`);
  if (url.username) bad.push(`the part before the @ hides that it opens ${host}`);
  const program = PROGRAM.test(url.pathname);
  const owner = ownerOf(host);
  if (program && isIpv4(host)) bad.push("it downloads a program from a bare IP address");
  else if (program && !owner) notes.push("it downloads a program file");
  if (isIpv4(host) && !program) (BAIT.test(url.pathname) ? bad : notes).push("it uses a bare IP address in place of a name");
  if (url.protocol === "http:") notes.push("it isn't encrypted (http)");
  if (OPEN_HOSTS.has(registered(host))) notes.push(`anyone can publish on ${registered(host)}`);
  return { bad, notes, owner, lookalike, bait: BAIT.test(host) };
}
