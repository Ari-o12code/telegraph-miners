// Keccak-256 as Ethereum uses it, for ENS name hashes.
const MASK = (1n << 64n) - 1n;
const RATE = 136;
const ROUNDS = [];
const SHIFTS = [];
{
  let x = 1;
  let y = 0;
  for (let t = 0; t < 24; t += 1) {
    SHIFTS.push([x + 5 * y, BigInt((((t + 1) * (t + 2)) / 2) % 64)]);
    [x, y] = [y, (2 * x + 3 * y) % 5];
  }
  let lfsr = 1;
  for (let round = 0; round < 24; round += 1) {
    let constant = 0n;
    for (let j = 0; j < 7; j += 1) {
      if (lfsr & 1) constant ^= 1n << BigInt(2 ** j - 1);
      lfsr = lfsr & 0x80 ? ((lfsr << 1) ^ 0x71) & 0xff : lfsr << 1;
    }
    ROUNDS.push(constant);
  }
}
const rotate = (value, by) => (by === 0n ? value : ((value << by) | (value >> (64n - by))) & MASK);

function permute(state) {
  for (const constant of ROUNDS) {
    const parity = [0, 1, 2, 3, 4].map((x) => state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20]);
    for (let x = 0; x < 5; x += 1) {
      const mix = parity[(x + 4) % 5] ^ rotate(parity[(x + 1) % 5], 1n);
      for (let y = 0; y < 25; y += 5) state[x + y] ^= mix;
    }
    const moved = new Array(25);
    moved[0] = state[0];
    for (const [index, by] of SHIFTS) {
      const x = index % 5;
      const y = Math.floor(index / 5);
      moved[y + 5 * ((2 * x + 3 * y) % 5)] = rotate(state[index], by);
    }
    for (let y = 0; y < 25; y += 5) for (let x = 0; x < 5; x += 1) state[x + y] = moved[x + y] ^ (~moved[((x + 1) % 5) + y] & MASK & moved[((x + 2) % 5) + y]);
    state[0] ^= constant;
  }
}

export function keccak256(bytes) {
  const padded = new Uint8Array((Math.floor(bytes.length / RATE) + 1) * RATE);
  padded.set(bytes);
  padded[bytes.length] ^= 0x01;
  padded[padded.length - 1] ^= 0x80;
  const view = new DataView(padded.buffer);
  const state = new Array(25).fill(0n);
  for (let block = 0; block < padded.length; block += RATE) {
    for (let word = 0; word < RATE / 8; word += 1) state[word] ^= view.getBigUint64(block + word * 8, true);
    permute(state);
  }
  const out = new DataView(new ArrayBuffer(32));
  for (let word = 0; word < 4; word += 1) out.setBigUint64(word * 8, state[word], true);
  return new Uint8Array(out.buffer);
}

const hex = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

export function nameHash(name) {
  let node = new Uint8Array(32);
  for (const label of name.split(".").reverse()) {
    const joined = new Uint8Array(64);
    joined.set(node);
    joined.set(keccak256(new TextEncoder().encode(label)), 32);
    node = keccak256(joined);
  }
  return hex(node);
}
