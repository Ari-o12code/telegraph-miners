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
  ["CWE-338", "predictable random value for a secret", 2, /(?:token|secret|password|key|nonce|session|otp|salt)\w*\s*=\s*[^;\n]*(?:Math\.random|random\.(?:random|randint|choice)|\brand)\s*\(/i],
  ["CWE-942", "any site can read signed-in responses, because the caller's own Origin is sent back as allowed", 4, /^(?![\s\S]*(?:\.includes\(|\.has\(|allowed\w*|allow_?list|whitelist|trusted|===?\s*["']https))(?:[\s\S]*\b(\w+)\s*=\s*[^;\n]{0,40}\borigin\b[^;\n]{0,10}[;\n][\s\S]*allow-?origin["'\]\s,:=(]+\s*\1\b|[\s\S]*allow-?origin["'\]\s,:=(]+\s*(?:req(?:uest)?\.\S*origin|origin\b|\$http_origin)|[\s\S]*\borigin\s*:\s*true\b[\s\S]{0,60}\bcredentials\s*:\s*true|[\s\S]*\borigin\s*=\s*req[\s\S]{0,60}headers?\[[^\]]{0,60}\]\s*=\s*origin\b)/i],
  ["CWE-347", "token accepted without checking its signature", 4, /\bjwt\.decode\s*\((?![^)]*\b(?:key|secret|algorithms)\b)|verify_signature["']?\s*:\s*False|algorithms?["']?\s*[:=]\s*\[?\s*["']none["']/i],
  ["CWE-1336", "template built from input", 4, /\brender_template_string\s*\((?!\s*["'][^"']*["']\s*[,)])|\bTemplate\s*\(\s*(?:request|req|input|user)/],
  ["CWE-943", "database filter taken straight from input", 3, /\.(?:find|findOne|update\w*|delete\w*|aggregate)\s*\(\s*(?:\{[^}]*:\s*)?req(?:uest)?\.(?:body|query|params)|\$where\b/],
  ["CWE-915", "every field of the request copied into a record", 3, /\bObject\.assign\s*\([^)]*req(?:uest)?\.body|\{\s*\.\.\.req(?:uest)?\.body|\.(?:create|update|save|insert)\s*\(\s*req(?:uest)?\.body\s*\)|\bparams\.permit!|\*\*request\.(?:json|form|data|POST)/],
  ["CWE-601", "redirect to an address taken from input", 2, /\b(?:res\.redirect|redirect|sendRedirect|header\s*\(\s*["']Location:\s*["']\s*\.)\s*\(?\s*(?:req(?:uest)?\.|\$_(?:GET|POST|REQUEST))/i],
  ["CWE-611", "XML parsed with outside entities allowed", 3, /resolve_entities\s*=\s*True|\bnoent\s*:\s*true|LIBXML_NOENT|\bDocumentBuilderFactory\.newInstance\(\)(?![\s\S]*disallow-doctype)/],
  ["CWE-79", "input sent back in a page without escaping", 3, /\bres\.(?:send|write|end)\s*\(\s*(?:`[^`]*<[^`]*\$\{\s*req|["'][^"']*<[^"']*["']\s*\+\s*req)|\|\s*safe\b|\bmark_safe\s*\(\s*request|return\s+f?["'][^"'\n]*<[^"'\n]*(?:\{|["']\s*\+\s*)request\./],
  ["CWE-22", "file path joined from input", 3, /\b(?:path\.join|os\.path\.join|path\.resolve|send_file|createReadStream|new File|Paths\.get)\s*\([^)\n]*(?:req(?:uest)?\.|\bfilename\b|user_?input|params\.)/],
  ["CWE-208", "secret compared in a way that leaks timing", 2, /\b(?:hmac|signature|digest)\w*(?:\([^)]*\))?\s*(?:===?|!==?)\s*\w|\b(?:token|hash|api_?key)\w*\s*(?:===?|!==?)\s*req(?:uest)?\.|\b(?:expected|provided)_?(?:hmac|signature|digest)\w*\s*(?:===?|!==?)/i],
  ["CWE-256", "password compared or stored as plain text", 3, /\bpassword\s*===?\s*(?:req(?:uest)?\.|user\.password|row\b|\w+\[["']password)|\buser\.password\s*===?\s*(?:password|req)/i],
  ["CWE-1004", "session cookie that scripts can read or that travels unencrypted", 2, /\bhttp_?only["']?\s*[:=]\s*false|\bsecure["']?\s*[:=]\s*false|SESSION_COOKIE_(?:SECURE|HTTPONLY)\s*=\s*False/i],
  ["CWE-352", "protection against forged requests turned off", 3, /\bcsrf\(\)\s*\.\s*disable\(\)|@csrf_exempt|\bcsrf\w*\s*[:=]\s*(?:false|disabled)/i],
  ["CWE-732", "files opened up to every user", 2, /\bchmod\s+(?:-R\s+)?0?777\b|\bos\.chmod\([^)]*0o?777|\bumask\(0\)/],
  ["CWE-329", "fixed or reused starting value for encryption", 2, /\b(?:iv|nonce)\s*=\s*(?:b?["'][^"']*["']|Buffer\.alloc\(\d+\)|bytes\(\d+\)|new byte\[\d+\])/i],
  ["CWE-1321", "object keys merged from input", 3, /__proto__|\b(?:_\.merge|merge|extend|defaultsDeep)\s*\([^)]*req(?:uest)?\.(?:body|query)/],
  ["CWE-252", "result of a token or coin transfer ignored", 2, /(?:^|[;{}]\s*)\s*\w+(?:\([^)]*\))?\.(?:send|transferFrom)\s*\([^;]*\)\s*;/],
  ["CWE-862", "sensitive function anyone can call", 4, /\bfunction\s+(?:withdraw\w*|mint\w*|setOwner|transferOwnership|pause|upgrade\w*|selfdestruct|kill|destroy|initialize)\s*\([^)]*\)\s*(?:external|public)\s*(?!\s*(?:onlyOwner|only\w+|initializer|nonReentrant\s+only\w+|view))(?:\{|returns)(?![\s\S]{0,120}(?:msg\.sender\s*==|==\s*msg\.sender|_check\w+|balances?\w*\[msg\.sender\]))/],
  ["CWE-489", "debug mode left on", 2, /\bdebug\s*=\s*True\b/],
];

const FIXES = {
  "CWE-89": "use prepared statements with bound values", "CWE-78": "pass arguments as a list without a shell, from an allowed set", "CWE-95": "never run input as code; parse it or look it up in an allowed set", "CWE-502": "use a plain format such as JSON, or a safe loader", "CWE-798": "move the secret to a secret store and rotate it",
  "CWE-79": "escape input for the page, or write it as text with textContent", "CWE-120": "use the length-checked versions, such as strncpy or snprintf, and check sizes", "CWE-295": "turn certificate checks back on, and trust a private authority by its own certificate", "CWE-22": "resolve the path and refuse anything outside the allowed folder", "CWE-918": "allow only known hosts and block private addresses",
  "CWE-477": "check msg.sender instead", "CWE-841": "update the balance before sending, and add a reentrancy guard", "CWE-829": "call only fixed, trusted addresses", "CWE-327": "use SHA-256 or AES-GCM, and Argon2id or bcrypt for passwords", "CWE-338": "use the system's secure random source, such as crypto.randomBytes or secrets", "CWE-489": "turn debug off outside development",
  "CWE-942": "compare the Origin with a fixed list of trusted sites and send Allow-Credentials only for those", "CWE-347": "verify the signature with a fixed algorithm and key", "CWE-1336": "keep templates fixed and pass input as values", "CWE-943": "check that each field is a plain string before it reaches the query", "CWE-915": "copy only the named fields a user may set", "CWE-601": "allow only relative paths or a fixed list of targets",
  "CWE-611": "turn off DTDs and outside entities in the parser", "CWE-208": "compare with a constant-time function, such as crypto.timingSafeEqual or hmac.compare_digest", "CWE-256": "store an Argon2id or bcrypt hash and compare with its verify function", "CWE-1004": "set HttpOnly, Secure and SameSite on the cookie", "CWE-352": "keep CSRF tokens on, or use SameSite cookies", "CWE-732": "give only the owner write access",
  "CWE-329": "make a new random value for every message", "CWE-1321": "copy known fields only, and refuse __proto__ and constructor", "CWE-252": "check the returned value, or use SafeERC20", "CWE-862": "limit it to the owner or a role",
};

export function looksLikeCode(text) {
  return /[;{}]|=>|\w\s*\([^)]*\)|^\s*(?:import|from|def|function|const|let|var|contract|pragma|#include)\b|\w\s*=\s*\S/m.test(text);
}

const LABEL = ["", "low", "medium", "high", "critical"];

export function reviewCode(text) {
  const found = RULES.filter(([, , , pattern]) => pattern.test(text)).map(([id, title, rank]) => ({ id, title, rank })).sort((a, b) => b.rank - a.rank).filter(({ id }, i, list) => list.findIndex((one) => one.id === id) === i);
  const top = found[0]?.rank ?? 0;
  const verdict = found.length === 0 ? "Secure" : top >= 3 ? "Insecure" : "Needs changes";
  const summary = found.length === 0
    ? "None of my pattern checks matched this snippet. That is not proof that it is safe."
    : `${found.length} ${found.length === 1 ? "weakness" : "weaknesses"} found, the worst rated ${LABEL[top]}: ${found.slice(0, 4).map(({ id, title }) => `${id}, ${title}. To fix it, ${FIXES[id]}`).join(". ")}.`;
  return { kind: "code", verdict, vulnerability_count: found.length, issues: found.map(({ id }) => id), summary, source: "pattern checks", answer: `${verdict}. ${summary}` };
}
