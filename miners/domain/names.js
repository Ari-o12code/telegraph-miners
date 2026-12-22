import { badInput } from "../../lib/errors.js";

const LABEL = /^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/;

// Accepts a bare name, or a URL or email address it can be read from.
export function parseName(text, field = "name") {
  let value = text.trim().toLowerCase();
  if (/^https?:\/\//.test(value)) {
    try {
      value = new URL(value).hostname;
    } catch {
      throw badInput(`${field} is not a valid web address.`);
    }
  } else if (/^[^@\s/]+@[^@\s/]+$/.test(value)) {
    value = value.split("@")[1];
  }
  value = value.replace(/\.$/, "");
  if (/[^\u0000-\u007f]/.test(value)) {
    try {
      value = new URL(`https://${value}`).hostname;
    } catch {
      throw badInput(`${field} is not a valid domain name.`);
    }
  }
  const labels = value.split(".");
  if (value.length > 253 || !labels.every((label) => LABEL.test(label))) {
    throw badInput(`${field} is not a valid domain name.`);
  }
  return value;
}

export function isIpv4(value) {
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(value) && value.split(".").every((part) => Number(part) <= 255);
}

function expandIpv6(value) {
  if (!/^[0-9a-f:]+$/i.test(value) || !value.includes(":")) return null;
  const halves = value.toLowerCase().split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves[1] ? halves[1].split(":") : [];
  const gap = 8 - head.length - tail.length;
  if (halves.length === 1 ? gap !== 0 : gap < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? gap : 0).fill("0"), ...tail];
  return groups.every((group) => /^[0-9a-f]{1,4}$/.test(group)) ? groups.map((group) => group.padStart(4, "0")) : null;
}

export function reverseName(address) {
  if (isIpv4(address)) return `${address.split(".").reverse().join(".")}.in-addr.arpa`;
  const groups = expandIpv6(address);
  return groups ? `${[...groups.join("")].reverse().join(".")}.ip6.arpa` : null;
}

const PRIVATE_V4 = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
];

const toNumber = (address) => address.split(".").reduce((total, part) => total * 256 + Number(part), 0);

export function isPublicAddress(address) {
  if (isIpv4(address)) {
    const value = toNumber(address);
    return !PRIVATE_V4.some(([base, bits]) => {
      const size = 2 ** (32 - bits);
      return Math.floor(value / size) === Math.floor(toNumber(base) / size);
    });
  }
  const groups = expandIpv6(address);
  // Global unicast only, less the documentation, Teredo and 6to4 ranges.
  if (!groups || !/^[23]/.test(groups[0])) return false;
  return !(groups[0] === "2002" || (groups[0] === "2001" && ["0000", "0db8"].includes(groups[1])));
}
