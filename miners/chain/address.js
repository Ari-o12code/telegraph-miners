import { badInput, notFound, unavailable } from "../../lib/errors.js";
import { CHAINS } from "./chains.js";
import { keccak256, nameHash } from "./keccak.js";
import { read } from "./rpc.js";

const REGISTRY = "0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e";
const ADDRESS = /^0x[0-9a-f]{40}$/i;
const NAME = /^(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+eth$/;
const ZERO = /^0x0*$/;

// Mixed-case addresses carry a checksum, so a mistyped one can be caught.
export function hasGoodChecksum(address) {
  const plain = address.slice(2);
  if (plain === plain.toLowerCase() || plain === plain.toUpperCase()) return true;
  const hash = keccak256(new TextEncoder().encode(plain.toLowerCase()));
  return [...plain].every((letter, i) => {
    const high = ((i % 2 === 0 ? hash[i >> 1] >> 4 : hash[i >> 1]) & 15) >= 8;
    return /\d/.test(letter) || letter === (high ? letter.toUpperCase() : letter.toLowerCase());
  });
}

export function parseAddress(text, field, strict = true) {
  if (!ADDRESS.test(text)) throw badInput(`${field} must be a 0x address with 40 hex digits.`);
  if (strict && !hasGoodChecksum(text)) throw badInput(`That ${field} fails its checksum, so it may be mistyped.`);
  return text.toLowerCase();
}

const wordToAddress = (word) => (/^0x[0-9a-f]{64}$/i.test(word ?? "") && !ZERO.test(word) ? `0x${word.slice(26).toLowerCase()}` : null);

async function resolveName(name) {
  const node = nameHash(name);
  const call = async (to, data) => (await read(CHAINS.ethereum, [["eth_call", [{ to, data }, "latest"]]], ([word]) => {
    if (typeof word !== "string") throw unavailable("Ethereum sent an unreadable answer. Try again shortly.");
    return { word };
  })).word;
  const resolver = wordToAddress(await call(REGISTRY, `0x0178b8bf${node}`));
  const address = resolver && wordToAddress(await call(resolver, `0x3b3b57de${node}`));
  if (!address) throw notFound(`${name} has no address set in the Ethereum Name Service.`);
  return address;
}

export async function findWallet(text) {
  const wanted = text.trim();
  if (NAME.test(wanted.toLowerCase())) return { address: await resolveName(wanted.toLowerCase()), name: wanted.toLowerCase() };
  return { address: parseAddress(wanted, "address", false), name: null, mistyped: !hasGoodChecksum(wanted) };
}
