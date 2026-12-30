// Fingerprints written in the text, compared character by character. No model is needed for that.
const KIND = { 32: "MD5", 40: "SHA-1", 56: "SHA-224", 64: "SHA-256", 96: "SHA-384", 128: "SHA-512" };
const HEX = /(?<![0-9a-z])[0-9a-f]{32,128}(?![0-9a-z])/gi;
const NEAR = /(?<![0-9a-z])[0-9a-z]{30,130}(?![0-9a-z])/gi;
const EMPTY = new Set(["d41d8cd98f00b204e9800998ecf8427e", "da39a3ee5e6b4b0d3255bfef95601890afd80709", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"]);
const FILE = /^[\s*:=|,"']{1,4}\(?([\w./-]*[\w-]+\.[a-z0-9]{1,8})\b/i;
const FILE_BEFORE = /([\w./-]*[\w-]+\.[a-z0-9]{1,8})\)?[\s:=|"']{1,5}$/i;
const NAMED = /\b(MD5|SHA-?1|SHA-?224|SHA-?256|SHA-?384|SHA-?512)\b/i;
const short = (hash) => `${hash.slice(0, 8)}...${hash.slice(-6)}`;
const NEXT = "Work the fingerprint out again on your own copy, and take the published one from the issuer's own site or signed list.";
const say = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
const where = (a, b) => [...a].findIndex((char, at) => char !== b[at]) + 1;

function read(text) {
  // Names stand either before every fingerprint or after it.
  const first = text.search(HEX);
  const ahead = first > 0 && FILE_BEFORE.test(text.slice(0, first));
  return [...text.matchAll(HEX)].filter(([hash]) => KIND[hash.length]).map((match) => {
    const [before, after] = [text.slice(Math.max(0, match.index - 80), match.index), text.slice(match.index + match[0].length, match.index + match[0].length + 80)];
    return { hash: match[0].toLowerCase(), at: match.index, file: (ahead ? before.match(FILE_BEFORE)?.[1] : after.match(FILE)?.[1] ?? before.match(FILE_BEFORE)?.[1])?.toLowerCase() ?? null, before };
  });
}

export function compareHashes(text) {
  const found = read(text);
  if (found.length === 0) {
    // A fingerprint with a letter past f, or of a length that no method gives.
    const claimed = text.match(/\b(MD5|SHA-?(?:1|224|256|384|512))\b[^0-9a-z]{0,4}(?:hash|sum|checksum|digest|fingerprint)?[^0-9a-z]{0,4}([0-9a-z]{16,140})\b/i);
    if (!claimed || !/\d/.test(claimed[2]) || !NEAR.test(claimed[2])) return null;
    return { verdict: "suspicious", confidence: 0.85, evidence: [`the ${claimed[1].toUpperCase()} value has ${claimed[2].length} characters${/[g-z]/i.test(claimed[2]) ? " and letters outside 0 to 9 and a to f" : ""}`], why: `${claimed[2]} can't be a ${claimed[1].toUpperCase()} fingerprint, so it proves nothing about the file.`, next: NEXT, by: "comparison in code" };
  }
  const byFile = new Map();
  for (const one of found) if (one.file) byFile.set(one.file, [...(byFile.get(one.file) ?? []), one.hash]);
  const pairs = [...byFile].filter(([, hashes]) => hashes.length === 2);
  if (byFile.size > 1 && pairs.length > 0) {
    const [good, bad] = [pairs.filter(([, [a, b]]) => a === b).map(([file]) => file), pairs.filter(([, [a, b]]) => a !== b)];
    const alone = [...byFile].filter(([, hashes]) => hashes.length === 1).map(([file]) => file);
    const parts = [good.length > 0 && `${say(good)} ${good.length === 1 ? "verifies" : "verify"}`, bad.length > 0 && `${say(bad.map(([file]) => file))} ${bad.length === 1 ? "does" : "do"} not`, alone.length > 0 && `${say(alone)} ${alone.length === 1 ? "is" : "are"} in only one of the lists`].filter(Boolean);
    return {
      verdict: bad.length > 0 ? "forged" : alone.length > 0 ? "suspicious" : "authentic", confidence: 0.97,
      evidence: [...bad.map(([file, [a, b]]) => `${file}: ${short(a)} against ${short(b)}, first different at character ${where(a, b)} (${a[where(a, b) - 1]} and ${b[where(a, b) - 1]})`), ...good.map((file) => `${file}: both fingerprints are the same`)].slice(0, 6),
      why: `${bad.length === 0 ? "Every fingerprint that is in both lists is the same." : ""}${bad.length > 0 ? `A different fingerprint means that ${bad.length === 1 ? "this file was" : "these files were"} changed or damaged after the first list was made. A single changed character is enough, so treat ${bad.length === 1 ? "it" : "them"} as altered.` : ""}`,
      lead: parts.join(", and "), next: NEXT, by: "comparison in code",
    };
  }
  const unlike = [...new Set(found.map(({ hash }) => hash))];
  if (found.length === 1) {
    const [{ hash }] = found;
    if (EMPTY.has(hash)) return { verdict: "suspicious", confidence: 0.95, evidence: [`${short(hash)} is the ${KIND[hash.length]} fingerprint of an empty file`], why: "That is the fingerprint of a file with nothing in it, so the document wasn't read when the fingerprint was made.", next: NEXT, by: "comparison in code" };
    const named = text.match(NAMED)?.[1].toUpperCase().replace(/^SHA-?/, "SHA-");
    if (named && named !== KIND[hash.length]) return { verdict: "suspicious", confidence: 0.85, evidence: [`it is called ${named} but has the length of ${KIND[hash.length]}`], why: `The fingerprint has ${hash.length} characters, and a ${named} one never has.`, next: NEXT, by: "comparison in code" };
    return null;
  }
  if (found.length !== 2) return null;
  const [a, b] = found.map(({ hash }) => hash);
  const kind = KIND[a.length];
  if (a.length !== b.length) return { verdict: "inconclusive", confidence: 0.6, evidence: [`one is ${kind} and the other is ${KIND[b.length]}`], why: `The two fingerprints were made with different methods, ${kind} and ${KIND[b.length]}, so they can't be compared.`, next: "Make both with the same method, SHA-256 if you can, and compare again.", by: "comparison in code" };
  if (unlike.length === 1) return { verdict: "authentic", confidence: 0.97, evidence: [`both ${kind} fingerprints are ${short(a)}`, "all characters match"], why: `The two ${kind} fingerprints are identical, so your copy is the same, byte for byte, as the file that the first one was made from.${/MD5|SHA-1$/.test(kind) ? ` ${kind} can be forged on purpose with effort, so prefer SHA-256 where it matters.` : ""}`, next: "This proves the copy is unaltered. That the original is genuine depends on where the published fingerprint came from.", by: "comparison in code" };
  return { verdict: "forged", confidence: 0.95, evidence: [`${short(a)} against ${short(b)}`, `first different at character ${where(a, b)} of ${a.length}`], why: `The two ${kind} fingerprints differ, so your copy is not the same file as the published one. It was changed, damaged or saved again after the fingerprint was made.`, next: "Download it again from the official source and compare once more. If it still differs, don't rely on it.", by: "comparison in code" };
}
