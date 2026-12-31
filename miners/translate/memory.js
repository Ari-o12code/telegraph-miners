import { unavailable } from "../../lib/errors.js";
import { fetchJson } from "../../lib/upstream.js";

const HOST = "api.mymemory.translated.net";
const CODES = "af am ar az be bg bn bs ca cs cy da de el en eo es et eu fa fi fr ga gl gu ha hi hr ht hu hy id ig is it ja jv ka kk km kn ko ku ky la lb lo lt lv mg mi mk ml mn mr ms mt my ne nl no ny om or pa pl ps pt pt-BR pt-PT ro ru rw sd si sk sl sm sn so sq sr st su sv sw ta te tg th tl tr uk ur uz vi xh yi yo zh-CN zh-TW zu".split(" ");
const ALSO = { "simplified chinese": "zh-CN", "portuguese (brazil)": "pt-BR", "portuguese (portugal)": "pt-PT", chinese: "zh-CN", mandarin: "zh-CN", "chinese (simplified)": "zh-CN", "traditional chinese": "zh-TW", "chinese (traditional)": "zh-TW", farsi: "fa", tagalog: "tl", filipino: "tl", gaelic: "ga", "castilian spanish": "es", "latin american spanish": "es", "mexican spanish": "es", "european french": "fr", "canadian french": "fr", bokmal: "no", burmese: "my", kinyarwanda: "rw", nepali: "ne", pidgin: null };
const names = new Intl.DisplayNames(["en"], { type: "language" });
const NAMED = { ...Object.fromEntries(CODES.map((code) => [names.of(code).toLowerCase(), code])), ...ALSO };
export const nameOf = (code) => { try { return names.of(code); } catch { return null; } };
export const codeOf = (word = "") => { const name = word.toLowerCase().trim(); return NAMED[name] ?? CODES.find((code) => code.toLowerCase() === name || code.split("-")[0] === name.split("-")[0] && name.length <= 5) ?? NAMED[name.split(/\s*[(,]/)[0]] ?? null; };

// The language and the bare text, when both stand in one request.
export function split(text, question = "", target = "") {
  const LANG = /\b(?:in|into|to)\s+((?:brazilian|simplified|traditional|european|latin american|mexican|canadian)?\s*\p{L}+(?:\s*\([^)]*\))?)/giu;
  const named = target || [...`${question} ${text}`.matchAll(LANG)].map(([, word]) => word).find((word) => codeOf(word)) || "";
  const [, said] = text.match(/^\W*(?:please |can you |could you )?(?:translate|how (?:do|would) (?:you|i) say|what is)\b[^"“«':]{0,60}["“«']([\s\S]+)["”»'][^"”»']{0,60}$/i) ?? text.match(/^\W*(?:please |can you |could you )?translate\b[^:\n]{0,120}:\s*([\s\S]+)$/i) ?? [];
  return { to: codeOf(named), body: (said ?? text).trim() };
}

const parts = (text) => {
  const size = (piece) => new TextEncoder().encode(piece).length;
  const out = [];
  for (const piece of text.split(/(?<=[.!?。！？]\s|\n)/)) {
    if (out.length && size(out.at(-1) + piece) <= 450) out[out.length - 1] += piece; else out.push(piece);
  }
  return out;
};

// A public translation memory, for when the model is out.
export async function fromMemory(text, to) {
  const pieces = parts(text).slice(0, 8);
  let from = null;
  const done = await Promise.all(pieces.map(async (piece) => {
    const { data } = await fetchJson(`https://${HOST}/get?${new URLSearchParams({ q: piece.trim(), langpair: `Autodetect|${to}` })}`, { hosts: [HOST], name: "MyMemory", timeoutMs: 12_000 });
    const said = data?.responseData?.translatedText;
    if (Number(data?.responseStatus) !== 200 || !said || /MYMEMORY WARNING|INVALID|QUERY LENGTH/i.test(said)) throw unavailable("The translation source is busy. Try again shortly.");
    from ??= data.responseData.detectedLanguage ?? null;
    return said + (piece.match(/\s+$/)?.[0] ?? "");
  }));
  return { done: done.join("").trim(), from: from && nameOf(from), to: nameOf(to) };
}
