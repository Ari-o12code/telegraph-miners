// How names are cut into words and filed. The list builder and the miner both use this.
const LETTERS = { ø: "o", đ: "d", ł: "l", ß: "ss", æ: "ae", œ: "oe", ı: "i", þ: "th", ð: "d" };
// Company forms and joining words, which don't tell one name from another.
const COMMON = new Set("the of and for in de la el al ul bin ibn abu abd mr mrs ms dr sir gen general col haji sheikh shaykh co company ltd limited llc inc incorporated corp corporation plc jsc pjsc ojsc oao ooo oo zao ao sa sarl srl gmbh ag kg nv bv spa llp lp fze fzco fzc dmcc pte pvt private joint stock public open closed liability group holding holdings aka".split(" "));

export const plain = (text) => String(text ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[øđłßæœıþð]/g, (letter) => LETTERS[letter]).replace(/['’`ʿʾ"]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// For text that plain() has been through already.
export function telling(text) {
  const all = text.split(" ").filter(Boolean);
  const kept = all.filter((word) => !COMMON.has(word) && word.length > 1);
  return kept.length > 0 ? kept : all;
}
export const wordsOf = (name) => telling(plain(name));

// The sound of a word, so that Hezbollah and Hizballah are filed together.
const skeleton = (word) => {
  const said = word.replace(/ph/g, "f").replace(/kh|[cq]/g, "k").replace(/w/g, "v").replace(/dj/g, "j");
  return `${said[0].replace(/[aeiouy]/, "a")}${said.slice(1).replace(/[aeiouyh]/g, "")}`.replace(/(.)\1+/g, "$1");
};

export const SHARDS = 2048;
export const DETAIL_FILES = 1024;
function hashOf(text) {
  let hash = 2166136261;
  for (const letter of text) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
  return hash >>> 0;
}
export const shardOf = (word) => hashOf(skeleton(word)) % SHARDS;
export const detailFile = (code) => hashOf(code) % DETAIL_FILES;

// Wallets written as hex mean the same in either case.
export const walletKey = (address) => (/^0x/i.test(address) ? address.toLowerCase() : address);
