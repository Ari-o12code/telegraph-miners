// Short static checks for a snippet. Each finds one weakness class.
const SQL = "(?:select\\s+.+\\s+from|insert\\s+into|update\\s+\\S+\\s+set|delete\\s+from)\\b";

const RULES = [
  ["CWE-89", "SQL built from strings", 4, new RegExp(`["'\`]\\s*${SQL}[^"'\`]*["'\`]\\s*(?:\\+|%|\\.\\s*\\$|\\.format\\()|f["']\\s*${SQL}[^"']*\\{|\`\\s*${SQL}[^\`]*\\$\\{|"\\s*${SQL}[^"]*\\$\\w`, "i")],
  ["CWE-78", "shell command built from input", 4, /\bos\.(system|popen)\s*\(\s*(?!["'][^"'+%{]*["']\s*\))|\bsubprocess\.\w+\([^)]*shell\s*=\s*True|\bchild_process\b[\s\S]*\bexec\(|\bexec(?:Sync)?\(\s*(?:`[^`]*\$\{|["'][^"']*["']\s*\+)|\b(?:shell_exec|passthru|system)\s*\(\s*\$/],
  ["CWE-95", "code run from a string", 4, /(?<![.\w])eval\s*\(\s*(?!["'][^"']*["']\s*\))|\bnew\s+Function\s*\(|(?<![.\w])exec\s*\(\s*(?:request|input|user|data|code|cmd)\b/],
  ["CWE-502", "unsafe deserialization", 4, /\bc?pickle\.loads?\s*\(|\byaml\.load\s*\((?![^)]*Safe)|\bunserialize\s*\(\s*\$|\bObjectInputStream\b|\bmarshal\.loads\s*\(/],
  ["CWE-798", "secret written in the code", 4, /\b(?:password|passwd|secret|api_?key|access_?key|auth_?token)\w*["']?\s*[:=]\s*["'][^"'\s$<{]{8,}["']|\bAKIA[0-9A-Z]{16}\b|\bghp_[A-Za-z0-9]{36}\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i],
  ["CWE-79", "HTML written without escaping", 3, /\.(?:inner|outer)HTML\s*\+?=\s*(?!\s*["'][^"'+]*["']\s*;?\s*$)|\bdocument\.write\s*\(|\bdangerouslySetInnerHTML\b|\becho\s+\$_(?:GET|POST|REQUEST)/],
  ["CWE-120", "unchecked memory copy", 3, /(?<![\w.])(?:gets|strcpy|strcat|sprintf|vsprintf)\s*\(/],
  ["CWE-295", "certificate checks turned off", 3, /\bverify\s*=\s*False\b|\brejectUnauthorized\s*:\s*false\b|\bInsecureSkipVerify\s*:\s*true\b|\bCURLOPT_SSL_VERIFYPEER\s*,\s*(?:false|0)|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["']?0/],
  ["CWE-22", "file path taken from input", 3, /\b(?:open|readFile|readFileSync|sendFile|include|require)\s*\(\s*(?:req(?:uest)?\.|\$_(?:GET|POST|REQUEST))/],
  ["CWE-918", "web address taken from input", 3, /\b(?:requests\.(?:get|post)|fetch|axios\.(?:get|post)|urlopen|file_get_contents)\s*\(\s*(?:req(?:uest)?\.|\$_(?:GET|POST|REQUEST))/],
  ["CWE-477", "login check by tx.origin", 3, /\btx\.origin\b/],
  ["CWE-841", "money sent before the balance is updated", 4, /\.call\{\s*value\s*:[\s\S]*?\}\s*\([\s\S]*?\)[\s\S]*?;[\s\S]*?\bbalances?\w*\[[^\]]+\]\s*(?:-=|=)/],
  ["CWE-829", "delegatecall to a given address", 3, /\.delegatecall\s*\(/],
  ["CWE-327", "broken hash or cipher", 2, /\b(?:md5|sha1)\s*\(|\bhashlib\.(?:md5|sha1)\b|createHash\(\s*["'](?:md5|sha1)["']|getInstance\(\s*["'](?:MD5|SHA-?1|DES)\b|\bMODE_ECB\b/i],
  ["CWE-338", "predictable random value for a secret", 2, /\b(?:token|secret|password|key|nonce|session)\w*\s*=\s*[^;\n]*(?:Math\.random|random\.(?:random|randint|choice)|\brand)\s*\(/i],
  ["CWE-489", "debug mode left on", 2, /\bdebug\s*=\s*True\b/],
];

export function looksLikeCode(text) {
  return /[;{}]|=>|\w\s*\([^)]*\)|^\s*(?:import|from|def|function|const|let|var|contract|pragma|#include)\b|\w\s*=\s*\S/m.test(text);
}

const LABEL = ["", "low", "medium", "high", "critical"];

export function reviewCode(text) {
  const found = RULES.filter(([, , , pattern]) => pattern.test(text)).map(([id, title, rank]) => ({ id, title, rank })).sort((a, b) => b.rank - a.rank);
  const top = found[0]?.rank ?? 0;
  const verdict = found.length === 0 ? "Secure" : top >= 3 ? "Insecure" : "Needs changes";
  const summary = found.length === 0
    ? "None of my pattern checks matched this snippet. That is not proof that it is safe."
    : `${found.length} ${found.length === 1 ? "weakness" : "weaknesses"} found, the worst rated ${LABEL[top]}: ${found.slice(0, 3).map(({ id, title }) => `${id}, ${title}`).join("; ")}.`;
  return { kind: "code", verdict, vulnerability_count: found.length, issues: found.map(({ id }) => id), summary, source: "pattern checks", answer: `${found.length}. ${verdict}. ${summary}` };
}
