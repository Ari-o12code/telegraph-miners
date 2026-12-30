// Short static checks for a snippet. Each finds one weakness class.
const SQL = "(?:select\\s+.+\\s+from|insert\\s+into|update\\s+\\S+\\s+set|delete\\s+from)\\b";

// Names people give to a value that came from outside.
const GIVEN = "(?:req(?:uest)?\\b|\\$_(?:GET|POST|REQUEST)|(?:user|client|customer|untrusted|supplied|external|remote|tenant)[_A-Z]\\w*|\\w*(?:[_a-z](?:Input|Supplied|Provided)|_input|_supplied\\w*|_provided\\w*|_from_(?:user|request|client))\\b|(?:params|query|input|body|webhook_?url|callback_?url|image_?url|target_?url|avatar_?url|webhookUrl|callbackUrl|imageUrl|targetUrl)\\b)";

const RULES = [
  ["CWE-89", "SQL injection, because the query is built from strings", 4, new RegExp(`["'\`]\\s*${SQL}[^"'\`]*["'\`]\\s*(?:\\+|%|\\.\\s*\\$|\\.format\\()|f["']\\s*${SQL}[^"']*\\{|\`\\s*${SQL}[^\`]*\\$\\{|"\\s*${SQL}[^"]*"\\s*(?:\\+|%\\s*[\\w(]|\\.format\\()|'\\s*${SQL}[^']*'\\s*(?:\\+|%\\s*[\\w(]|\\.format\\()|"\\s*${SQL}[^"]*\\$\\w`, "i")],
  ["CWE-78", "command injection, because a shell command is built from input", 4, /\bos\.(system|popen)\s*\(\s*(?!["'][^"'+%{]*["']\s*\))|\bsubprocess\.\w+\([^)]*shell\s*=\s*True|\bchild_process\b[\s\S]*\bexec\(|\bexec(?:Sync)?\(\s*(?:`[^`]*\$\{|["'][^"']*["']\s*\+)|\b(?:shell_exec|passthru|system)\s*\(\s*\$/],
  ["CWE-95", "code injection, because text is run as code", 4, /(?<![.\w])eval\s*\(\s*(?!["'][^"']*["']\s*\))|\bnew\s+Function\s*\(|(?<![.\w])exec\s*\(\s*(?:request|input|user|data|code|cmd)\b/],
  ["CWE-502", "unsafe deserialization", 4, /\bc?pickle\.loads?\s*\(|\byaml\.load\s*\((?![^)]*Safe)|\bunserialize\s*\(\s*\$|\bObjectInputStream\b|\bmarshal\.loads\s*\(/],
  ["CWE-798", "secret written in the code", 4, /\b(?:password|passwd|secret|api_?key|access_?key|auth_?token)\w*["']?\s*[:=]\s*["'][^"'\s$<{]{8,}["']|\bAKIA[0-9A-Z]{16}\b|\bghp_[A-Za-z0-9]{36}\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i],
  ["CWE-79", "cross-site scripting (XSS), because HTML is written without escaping", 3, /\.(?:inner|outer)HTML\s*\+?=\s*(?!\s*["'][^"'+]*["']\s*;?\s*$)|\bdocument\.write\s*\(|\bdangerouslySetInnerHTML\b|\becho\s+\$_(?:GET|POST|REQUEST)/],
  ["CWE-120", "unchecked memory copy", 3, /(?<![\w.])(?:gets|strcpy|strcat|sprintf|vsprintf)\s*\(/],
  ["CWE-295", "certificate checks turned off", 3, /\bverify\s*=\s*False\b|\brejectUnauthorized\s*:\s*false\b|\bInsecureSkipVerify\s*:\s*true\b|\bCURLOPT_SSL_VERIFYPEER\s*,\s*(?:false|0)|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["']?0/],
  ["CWE-22", "path traversal, because a file path is taken from input", 3, new RegExp(`\\b(?:open|readFile|readFileSync|sendFile|include|require)\\s*\\(\\s*(?:["'\`][^"'\`]*["'\`]\\s*[+.]\\s*)?${GIVEN}`)],
  ["CWE-918", "server-side request forgery (SSRF), because the server fetches an address taken from input", 3, new RegExp(`\\b(?:requests\\.(?:get|post|put|head|request)|httpx\\.\\w+|fetch|axios(?:\\.\\w+)?|got|urlopen|file_get_contents|curl_init|http\\.Get|HttpGet|openStream|RestTemplate\\S*|needle\\.get)\\s*\\(\\s*(?:["'\\w]+\\s*,\\s*)?(?:new URL\\()?${GIVEN}`)],
  ["CWE-477", "login check by tx.origin", 3, /\btx\.origin\b/],
  ["CWE-841", "reentrancy, because money is sent before the balance is updated", 4, /\.call\{\s*value\s*:[\s\S]*?\}\s*\([\s\S]*?\)[\s\S]*?;[\s\S]*?\bbalances?\w*\[[^\]]+\]\s*(?:-=|=)/],
  ["CWE-829", "delegatecall to a given address", 3, /\.delegatecall\s*\(/],
  ["CWE-327", "broken hash or cipher", 2, /\b(?:md5|sha1)\s*\(|\bhashlib\.(?:md5|sha1)\b|createHash\(\s*["'](?:md5|sha1)["']|getInstance\(\s*["'](?:MD5|SHA-?1|DES)\b|\bMODE_ECB\b/i],
  ["CWE-338", "predictable random value for a secret", 2, /(?:token|secret|password|key|nonce|session|otp|salt)\w*\s*=\s*[^;\n]*(?:Math\.random|random\.(?:random|randint|choice)|\brand)\s*\(/i],
  ["CWE-942", "any site can read signed-in responses, because the caller's own Origin is sent back as allowed", 4, /^(?![\s\S]*(?:\.includes\(|\.has\(|allowed\w*|allow_?list|whitelist|trusted|===?\s*["']https))(?:[\s\S]*\b(\w+)\s*=\s*[^;\n]{0,40}\borigin\b[^;\n]{0,10}[;\n][\s\S]*allow-?origin["'\]\s,:=(]+\s*\1\b|[\s\S]*allow-?origin["'\]\s,:=(]+\s*(?:req(?:uest)?\.\S*origin|origin\b|\$http_origin)|[\s\S]*\borigin\s*:\s*true\b[\s\S]{0,60}\bcredentials\s*:\s*true|[\s\S]*\borigin\s*=\s*req[\s\S]{0,60}headers?\[[^\]]{0,60}\]\s*=\s*origin\b)/i],
  ["CWE-347", "token accepted without checking its signature", 4, /\bjwt\.decode\s*\((?![^)]*\b(?:key|secret|algorithms)\b)|verify_signature["']?\s*:\s*False|algorithms?["']?\s*[:=]\s*\[?\s*["']none["']/i],
  ["CWE-1336", "server-side template injection, because a template is built from input", 4, /\brender_template_string\s*\((?!\s*["'][^"']*["']\s*[,)])|\bTemplate\s*\(\s*(?:request|req|input|user)/],
  ["CWE-943", "NoSQL injection, because a database filter is taken straight from input", 3, /\.(?:find|findOne|update\w*|delete\w*|aggregate)\s*\(\s*(?:\{[^}]*:\s*)?req(?:uest)?\.(?:body|query|params)|\$where\b/],
  ["CWE-915", "mass assignment, because every field of the request is copied into a record", 3, /\bObject\.assign\s*\([^)]*req(?:uest)?\.body|\{\s*\.\.\.req(?:uest)?\.body|\.(?:create|update|save|insert)\s*\(\s*req(?:uest)?\.body\s*\)|\bparams\.permit!|\*\*request\.(?:json|form|data|POST)/],
  ["CWE-601", "open redirect, because the target is taken from input", 2, /\b(?:res\.redirect|redirect|sendRedirect|header\s*\(\s*["']Location:\s*["']\s*\.)\s*\(?\s*(?:req(?:uest)?\.|\$_(?:GET|POST|REQUEST))/i],
  ["CWE-611", "XML external entity injection (XXE), because outside entities are allowed", 3, /resolve_entities\s*=\s*True|\bnoent\s*:\s*true|LIBXML_NOENT|\bDocumentBuilderFactory\.newInstance\(\)(?![\s\S]*disallow-doctype)/],
  ["CWE-79", "cross-site scripting (XSS), because input is sent back in a page without escaping", 3, /\bres\.(?:send|write|end)\s*\(\s*(?:`[^`]*<[^`]*\$\{\s*req|["'][^"']*<[^"']*["']\s*\+\s*req)|\|\s*safe\b|\bmark_safe\s*\(\s*request|return\s+f?["'][^"'\n]*<[^"'\n]*(?:\{|["']\s*\+\s*)request\./],
  ["CWE-22", "path traversal, because a file path is joined from input", 3, /\b(?:path\.join|os\.path\.join|path\.resolve|send_file|createReadStream|new File|Paths\.get)\s*\([^)\n]*(?:req(?:uest)?\.|\bfilename\b|user_?input|params\.)/],
  ["CWE-208", "timing attack, because a secret is compared in a way that leaks timing", 2, /\b(?:hmac|signature|digest)\w*(?:\([^)]*\))?\s*(?:===?|!==?)\s*\w|\b(?:token|hash|api_?key)\w*\s*(?:===?|!==?)\s*req(?:uest)?\.|\b(?:expected|provided)_?(?:hmac|signature|digest)\w*\s*(?:===?|!==?)/i],
  ["CWE-256", "password compared or stored as plain text", 3, /\bpassword\s*===?\s*(?:req(?:uest)?\.|user\.password|row\b|\w+\[["']password)|\buser\.password\s*===?\s*(?:password|req)/i],
  ["CWE-1004", "session cookie that scripts can read or that travels unencrypted", 2, /\bhttp_?only["']?\s*[:=]\s*false|\bsecure["']?\s*[:=]\s*false|SESSION_COOKIE_(?:SECURE|HTTPONLY)\s*=\s*False/i],
  ["CWE-352", "cross-site request forgery (CSRF), because the protection is turned off", 3, /\bcsrf\(\)\s*\.\s*disable\(\)|@csrf_exempt|\bcsrf\w*\s*[:=]\s*(?:false|disabled)/i],
  ["CWE-732", "files opened up to every user", 2, /\bchmod\s+(?:-R\s+)?0?777\b|\bos\.chmod\([^)]*0o?777|\bumask\(0\)/],
  ["CWE-329", "fixed or reused starting value for encryption", 2, /\b(?:iv|nonce)\s*=\s*(?:b?["'][^"']*["']|Buffer\.alloc\(\d+\)|bytes\(\d+\)|new byte\[\d+\])/i],
  ["CWE-1321", "prototype pollution, because object keys are merged from input", 3, /__proto__|\b(?:_\.merge|merge|extend|defaultsDeep)\s*\([^)]*req(?:uest)?\.(?:body|query)/],
  ["CWE-252", "result of a token or coin transfer ignored", 2, /(?:^|[;{}]\s*)\s*\w+(?:\([^)]*\))?\.(?:send|transferFrom)\s*\([^;]*\)\s*;/],
  ["CWE-862", "sensitive function anyone can call", 4, /\bfunction\s+(?:withdraw\w*|mint\w*|setOwner|transferOwnership|pause|upgrade\w*|selfdestruct|kill|destroy|initialize)\s*\([^)]*\)\s*(?:external|public)\s*(?!\s*(?:onlyOwner|only\w+|initializer|nonReentrant\s+only\w+|view))(?:\{|returns)(?![\s\S]{0,120}(?:msg\.sender\s*==|==\s*msg\.sender|_check\w+|balances?\w*\[msg\.sender\]))/],
  ["CWE-489", "debug mode left on", 2, /\bdebug\s*=\s*True\b/],
];

const FIXES = {
  "CWE-89": "use prepared statements with bound values, and give the database account only the rights it needs", "CWE-78": "pass arguments as a list without a shell, from an allowed set", "CWE-95": "never run input as code; parse it or look it up in an allowed set", "CWE-502": "use a plain format such as JSON, or a safe loader", "CWE-798": "move the secret to a secret store and rotate it",
  "CWE-79": "escape input for the page, or write it as text with textContent", "CWE-120": "use the length-checked versions, such as strncpy or snprintf, and check sizes", "CWE-295": "turn certificate checks back on, and trust a private authority by its own certificate", "CWE-22": "resolve the path and refuse anything outside the allowed folder", "CWE-918": "allow only known hosts over HTTPS, resolve the name and block private, loopback and link-local addresses, turn redirects off and send the request through a restricted proxy",
  "CWE-477": "check msg.sender instead", "CWE-841": "update the balance before sending, and add a reentrancy guard", "CWE-829": "call only fixed, trusted addresses", "CWE-327": "use SHA-256 or AES-GCM, and Argon2id or bcrypt for passwords", "CWE-338": "use the system's secure random source, such as crypto.randomBytes or secrets", "CWE-489": "turn debug off outside development",
  "CWE-942": "compare the Origin with a fixed list of trusted sites and send Allow-Credentials only for those", "CWE-347": "verify the signature with a fixed algorithm and key", "CWE-1336": "keep templates fixed and pass input as values", "CWE-943": "check that each field is a plain string before it reaches the query", "CWE-915": "copy only the named fields a user may set", "CWE-601": "allow only relative paths or a fixed list of targets",
  "CWE-611": "turn off DTDs and outside entities in the parser", "CWE-208": "compare with a constant-time function, such as crypto.timingSafeEqual or hmac.compare_digest", "CWE-256": "store an Argon2id or bcrypt hash and compare with its verify function", "CWE-1004": "set HttpOnly, Secure and SameSite on the cookie", "CWE-352": "keep CSRF tokens on, or use SameSite cookies", "CWE-732": "give only the owner write access",
  "CWE-329": "make a new random value for every message", "CWE-1321": "copy known fields only, and refuse __proto__ and constructor", "CWE-252": "check the returned value, or use SafeERC20", "CWE-862": "limit it to the owner or a role",
};

const IMPACT = {
  "CWE-89": "An attacker can read, change or delete anything in the database, or sign in as someone else.", "CWE-78": "An attacker can run any command on the server.", "CWE-95": "An attacker can run code of their own.", "CWE-502": "A crafted object can run code on the server.", "CWE-798": "Anyone who sees the code can use the secret.",
  "CWE-79": "An attacker's script runs in other people's browsers and can take over their sessions.", "CWE-120": "Long input can overwrite memory, crash the program or run code.", "CWE-295": "Someone on the network can pose as the server and read or change the traffic.", "CWE-22": "An attacker can read or overwrite files outside the intended folder, such as settings and keys.",
  "CWE-918": "An attacker can make the server call internal services and the cloud metadata address 169.254.169.254, and so steal credentials or other customers' data.", "CWE-841": "The receiver can call back in and drain the contract.", "CWE-347": "Anyone can forge a token and sign in as any user.", "CWE-1336": "An attacker can run code on the server through the template.",
  "CWE-943": "An attacker can pass an operator such as $ne and skip the check.", "CWE-915": "A user can set fields they shouldn't, such as their own role.", "CWE-601": "An attacker can send people from your address to a phishing page.", "CWE-611": "An attacker can read files on the server or make it call other addresses.", "CWE-352": "Another site can act for a signed-in user.",
  "CWE-862": "Anyone can call it.", "CWE-942": "Another site can read a signed-in user's data.", "CWE-338": "An attacker can guess the value.", "CWE-327": "It can be cracked or forged.", "CWE-256": "One leak exposes every password.",
};

export function looksLikeCode(text) {
  return /[;{}]|=>|\w\s*\([^)]*\)|^\s*(?:import|from|def|function|const|let|var|contract|pragma|#include)\b|\w\s*=\s*\S/m.test(text);
}

const LABEL = ["", "low", "medium", "high", "critical"];

const SHARED = /\bmulti-?tenant|\btenants?\b|\bsaas\b/i;

export function reviewCode(text, setting = "") {
  const found = RULES.filter(([, , , pattern]) => pattern.test(text)).map(([id, title, rank]) => ({ id, title, rank })).sort((a, b) => b.rank - a.rank).filter(({ id }, i, list) => list.findIndex((one) => one.id === id) === i);
  const top = found[0]?.rank ?? 0;
  const verdict = found.length === 0 ? "Secure" : top >= 3 ? "Insecure" : "Needs changes";
  const summary = found.length === 0
    ? "None of my pattern checks matched this snippet. That is not proof that it is safe."
    : `${found.length} ${found.length === 1 ? "weakness" : "weaknesses"} found, the worst rated ${LABEL[top]}: ${found.slice(0, 4).map(({ id, title }) => `${id}, ${title}.${IMPACT[id] ? ` ${IMPACT[id]}` : ""} To fix it, ${FIXES[id]}`).join(". ")}.${SHARED.test(setting) && top >= 3 ? " In a service that many customers share, one customer could reach another's data, so treat it as urgent." : ""}`;
  return { kind: "code", verdict, vulnerability_count: found.length, issues: found.map(({ id }) => id), summary, source: "pattern checks", answer: `${verdict}. ${summary}` };
}
