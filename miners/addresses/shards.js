// Where an address sits in the DB-IP Lite tables that scripts/places.js cuts into small files.
export const number = (ip) => ip.split(".").reduce((sum, part) => sum * 256 + Number(part), 0);
// An IPv4 file covers 2^21 addresses, so there are 2,048 of them.
export const SPAN = 2 ** 21;
export const fileOf = (value) => `/4/${Math.floor(value / SPAN).toString(36)}.txt`;

// The first 48 bits of an IPv6 address.
export function head6(ip) {
  const [left, right] = ip.toLowerCase().split("::");
  const parts = left ? left.split(":") : [];
  if (right !== undefined) { const tail = right ? right.split(":") : []; while (parts.length + tail.length < 8) parts.push("0"); parts.push(...tail); }
  return parts.slice(0, 3).reduce((sum, part) => sum * 65_536 + parseInt(part || "0", 16), 0);
}
export const file6 = (head) => `/6/${Math.floor(head / 2 ** 36).toString(36)}.txt`;

// The last row that starts at or before the value. Rows are "start|rest", sorted.
export function rowAt(lines, value) {
  let [low, high] = [0, lines.length - 1];
  const start = (line) => parseInt(line.slice(0, line.indexOf("|")), 36);
  if (high < 0 || start(lines[0]) > value) return null;
  while (low < high) { const middle = (low + high + 1) >> 1; if (start(lines[middle]) <= value) low = middle; else high = middle - 1; }
  return lines[low].split("|").slice(1);
}

export function readPlace(text, value) {
  const [places, ranges, networks] = text.split("\n\n").map((part) => part.split("\n").filter(Boolean));
  const [code, region, city, lat, lon] = (places[parseInt(rowAt(ranges, value)?.[0] ?? "z", 36)] ?? "").split("|");
  const [end, asn, isp] = rowAt(networks ?? [], value) ?? [];
  const known = end && parseInt(end, 36) >= value;
  if (!/^[A-Z]{2}$/.test(code) || code === "ZZ") return null;
  return { code, region: region || null, city: city || null, lat: lat ? Number(lat) : null, lon: lon ? Number(lon) : null, asn: known ? Number(asn) : null, isp: known ? isp : null };
}
