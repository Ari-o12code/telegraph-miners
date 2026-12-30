const LETTERS = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const P = 2n ** 255n - 19n;
const D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;
const PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

export const inHex = (text, bytes) => [...text].reduce((sum, letter) => sum * 58n + BigInt(LETTERS.indexOf(letter)), 0n).toString(16).padStart(bytes * 2, "0");
const bytesOf = (text) => Uint8Array.from(inHex(text, 32).match(/../g), (pair) => Number.parseInt(pair, 16));
export function base58(bytes) {
  let value = bytes.reduce((sum, byte) => sum * 256n + BigInt(byte), 0n);
  let text = "";
  for (; value > 0n; value /= 58n) text = LETTERS[Number(value % 58n)] + text;
  return "1".repeat(bytes.findIndex((byte) => byte !== 0)) + text;
}

function power(base, exponent) {
  let [result, square] = [1n, base % P];
  for (let left = exponent; left > 0n; left >>= 1n) {
    if (left & 1n) result = (result * square) % P;
    square = (square * square) % P;
  }
  return result;
}

// Whether 32 bytes are a point on the ed25519 curve. A program's own address never is.
export function onCurve(bytes) {
  const y = [...bytes].reverse().reduce((sum, byte, i) => sum * 256n + BigInt(i === 0 ? byte & 127 : byte), 0n) % P;
  const squared = (y * y) % P;
  const x = ((squared - 1n + P) * power(D * squared + 1n, P - 2n)) % P;
  return x === 0n || power(x, (P - 1n) / 2n) === 1n;
}

// The account where a Solana wallet keeps one token.
export async function tokenAccount(wallet, mint, program) {
  const [owner, token, holder, own] = [wallet, program, mint, PROGRAM].map(bytesOf);
  for (let bump = 255; bump >= 0; bump -= 1) {
    const seed = new Uint8Array([...owner, ...token, ...holder, bump, ...own, ...new TextEncoder().encode("ProgramDerivedAddress")]);
    const found = new Uint8Array(await crypto.subtle.digest("SHA-256", seed));
    if (!onCurve(found)) return base58(found);
  }
  return null;
}
