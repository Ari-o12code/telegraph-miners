// Checks for weaknesses that a pattern can show in Solidity or Vyper source.
const GUARD = /\bonly\w+|\bhasRole|\b_check(?:Owner|Role)|\brequire\s*\(\s*(?:msg\.sender|_msgSender\(\)|owner|isOwner|authorized)|\bmsg\.sender\s*(?:==|!=)|\bauth\b|\binitializer\b|\brequiresAuth\b/;
const RANK = { critical: 4, high: 3, medium: 2, low: 1 };

const functions = (code) => [...code.matchAll(/\bfunction\s+(\w+)\s*\(([^)]*)\)([^{};]*)\{/g)].map((match) => {
  let depth = 1;
  let end = match.index + match[0].length;
  while (end < code.length && depth > 0) {
    if (code[end] === "{") depth += 1;
    else if (code[end] === "}") depth -= 1;
    end += 1;
  }
  return { name: match[1], head: match[3], body: code.slice(match.index + match[0].length, end - 1) };
});

export function findWeaknesses(code) {
  const found = [];
  const add = (severity, title, where) => found.some((one) => one.title === title) || found.push({ severity, title, where: where ?? null });
  const old = Number(code.match(/pragma\s+solidity\s*[\^>=~<\s]*0\.(\d+)/)?.[1] ?? 8);
  for (const { name, head, body } of functions(code)) {
    const open = /\b(?:public|external)\b/.test(head) && !/\b(?:view|pure)\b/.test(head);
    const guarded = GUARD.test(head) || GUARD.test(body);
    const paid = body.search(/\.call(?:\.value\s*\(|\s*\{\s*value)|\.call\.value/);
    if (paid !== -1 && /\b\w*(?:balance|deposit|share|stake|credit)\w*\s*\[[^\]]+\]\s*(?:-=|=)/i.test(body.slice(paid)) && !/nonReentrant|\block\b/.test(head)) add("critical", "reentrancy: money is sent before the balance is updated", name);
    if (open && !guarded && /\bselfdestruct\s*\(|\bsuicide\s*\(/.test(body)) add("critical", "anyone can destroy the contract", name);
    if (open && !guarded && /^(?:mint|issue)/i.test(name) && /\b_mint\s*\(|totalSupply\s*\+=|balances?\w*\[[^\]]+\]\s*\+=/i.test(body)) add("critical", "anyone can mint tokens", name);
    if (open && !guarded && /^(?:setOwner|transferOwnership|changeOwner|initialize|init|setAdmin|setImplementation|upgradeTo)/i.test(name)) add("critical", "anyone can take control", name);
    if (open && !guarded && /^(?:withdrawAll|emergencyWithdraw|sweep|drain|rescue|withdrawFunds)/i.test(name) && !/\[\s*msg\.sender\s*\]/.test(body)) add("critical", "anyone can take the funds", name);
    if (open && !guarded && /\.delegatecall\s*\(/.test(body)) add("critical", "delegatecall open to anyone", name);
    if (/\btx\.origin\b/.test(body)) add("high", "access check by tx.origin", name);
    if (/(?:^|[;{}])\s*(?:payable\s*\([^)]*\)|\w[\w.[\]]*)\.(?:call|send)\s*(?:\{[^}]*\})?\s*\([^;]*\)\s*;/.test(body) && !/\(\s*bool\s+\w+/.test(body)) add("medium", "the result of a low-level call is ignored", name);
    if (/\b(?:random|winner|lottery|seed|roll)\w*/i.test(name + body) && /block\.(?:timestamp|number|difficulty|prevrandao)|blockhash\s*\(|\bnow\b/.test(body)) add("high", "randomness from block data can be predicted", name);
    if (/getReserves\s*\(|slot0\s*\(/.test(body) && /price|value|amount/i.test(name + body)) add("high", "price read from a pool's spot state can be moved by a flash loan", name);
    if (/\bfor\s*\([^)]*\.length/.test(body) && /\.transfer\s*\(|\.call|\.send\s*\(/.test(body)) add("medium", "a loop that pays many addresses can run out of gas", name);
  }
  if (old < 8 && !/SafeMath/.test(code) && /[-+*]=?\s*\w/.test(code) && /balance|amount|supply/i.test(code)) add("high", "integer overflow: compiled before Solidity 0.8 with no SafeMath");
  if (/\becrecover\s*\(/.test(code) && !/address\s*\(\s*0\s*\)/.test(code)) add("medium", "ecrecover's zero address isn't refused");
  return found.sort((a, b) => RANK[b.severity] - RANK[a.severity]);
}

// Powers that an owner keeps. Not flaws, but a holder should know.
export const ownerPowers = (code) => [
  [/function\s+(?:pause|_pause)\b/, "pause"], [/function\s+\w*(?:blacklist|blocklist|freeze|denylist)\w*/i, "block addresses"], [/function\s+(?:mint|issue)\w*\s*\([^)]*\)[^{]*\bonly/i, "mint"],
  [/function\s+set\w*(?:fee|tax)\w*/i, "change fees"], [/function\s+(?:upgradeTo|_authorizeUpgrade)/, "replace the code"],
].filter(([pattern]) => pattern.test(code)).map(([, power]) => power);

export const looksLikeSource = (text) => /\bcontract\s+\w+|\bfunction\s+\w+\s*\(|\bpragma\s+solidity|@external|\bmapping\s*\(|\bdef\s+\w+\(/.test(text);
