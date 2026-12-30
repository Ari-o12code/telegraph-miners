// Weaknesses described in plain words, or shown by a build or settings file, for when no model can read them.
// Each: CWE id, title, whether it is serious, the pattern and the fix.
const SECRET = "(?:passwords?|passcodes?|tokens?|credentials?|secrets?|(?:api|private|encryption|signing) keys?|card (?:numbers?|data|details)|personal data|session ids?|seed phrases?)";
const RULES = [
  ["CWE-312", "sensitive data kept unencrypted", true, `${SECRET}[^.]{0,60}\\b(?:in|as) (?:plain ?text|clear ?text|the clear)|\\b(?:plain ?text|clear ?text|unencrypted|unhashed)\\b[^.]{0,30}${SECRET}|${SECRET}[^.]{0,40}\\b(?:unencrypted|unhashed|without (?:encryption|hashing))`, "Encrypt or hash it, and keep it in protected storage."],
  ["CWE-532", "secrets written to logs", true, `\\b(?:logs?|logged|logging|prints?)\\b[^.]{0,40}${SECRET}|${SECRET}[^.]{0,40}\\b(?:in|to) (?:the |our |its )?(?:\\w+ )?logs?\\b`, "Keep secrets out of logs and rotate those already logged."],
  ["CWE-798", "secret written in the code", true, `\\bhard-?coded\\b[^.]{0,40}${SECRET}|${SECRET}[^.]{0,40}\\b(?:hard-?coded|committed to (?:git|the repo\\w*)|in the source code)`, "Move the secret to a secret store and rotate it."],
  ["CWE-1392", "default credentials left in place", true, "\\bdefault (?:admin(?:istrator)? )?(?:passwords?|credentials?|logins?)\\b|\\badmin\\s*[/:]\\s*admin\\b", "Set new credentials before it goes online."],
  ["CWE-89", "SQL injection", true, "\\bsql injection\\b|(?:concatenat\\w*|joins?|interpolat\\w*|insert\\w*)[^.]{0,60}\\b(?:sql|(?:database )?quer(?:y|ies))\\b|\\b(?:sql|query|queries)\\b[^.]{0,60}\\b(?:concatenat\\w*|string formatting|interpolat\\w*)", "Use parameterised queries."],
  ["CWE-79", "cross-site scripting", true, "\\bcross-?site scripting\\b|\\bxss\\b|\\b(?:unescaped|unsaniti[sz]ed|raw)\\b[^.]{0,40}\\b(?:html|comments?|input|page|markup)\\b|\\bwithout (?:escaping|encoding|saniti[sz]\\w*)\\b[^.]{0,40}\\b(?:html|page|browser)?", "Escape output for the place it lands in and add a content security policy."],
  ["CWE-306", "no sign-in on a sensitive function", true, "\\b(?:no|without|lacks?|missing|needs? no|requires? no) (?:any )?(?:authentication|auth|login|sign-?in)\\b|\\bunauthenticated\\b[^.]{0,40}\\b(?:endpoint|access|api|admin|users?|requests?)", "Require sign-in and check the caller's role on the server."],
  ["CWE-639", "records open to other users by changing an id", true, "\\b(?:chang\\w+|guess\\w*|increment\\w*|any)\\b[^.]{0,30}\\bids?\\b[^.]{0,80}\\b(?:other|another|any|someone)|\\bidor\\b|\\b(?:another|other|someone else's?)\\b[^.]{0,60}\\bby (?:chang|edit|guess|increment)\\w*[^.]{0,30}\\b(?:ids?|numbers?|parameters?)\\b|\\b(?:never|not|doesn't|does not|no)\\b[^.]{0,20}\\bcheck\\w*[^.]{0,40}\\b(?:owner\\w*|belongs?|permissions?)\\b", "Check on the server that the record belongs to the caller."],
  ["CWE-352", "no protection against forged requests", false, "\\b(?:no|without|missing|lacks?|disabled?)\\b[^.]{0,20}\\b(?:csrf|cross-?site request forgery|anti-?forgery)\\b|\\bcsrf\\b[^.]{0,30}\\b(?:disabled|turned off|missing|absent)", "Add a CSRF token or strict SameSite cookies."],
  ["CWE-502", "unsafe deserialization", true, "\\b(?:deseriali[sz]\\w*|unpickl\\w*|pickle)\\b[^.]{0,60}\\b(?:untrusted|user|client|request|upload\\w*|cookie|network)", "Use a plain data format such as JSON and check it against a schema."],
  ["CWE-94", "user input run as code or a command", true, "\\beval\\b[^.]{0,40}\\b(?:user|input|request)|\\b(?:command|code) injection\\b|\\buser(?:'s)? input\\b[^.]{0,40}\\b(?:shell|command line|system command)", "Never pass input to an interpreter; call the program with a fixed argument list."],
  ["CWE-918", "server-side request forgery", true, "\\bssrf\\b|\\bserver-?side request forgery\\b|\\bfetch\\w*[^.]{0,30}\\b(?:any|user-?supplied|arbitrary)\\b[^.]{0,20}\\b(?:url|link|address)", "Allow only known hosts and block private addresses."],
  ["CWE-22", "path traversal", true, "\\b(?:path|directory) traversal\\b|\\bfile ?(?:name|path)s?\\b[^.]{0,40}\\b(?:from|supplied by) (?:the )?(?:user|request|client)", "Resolve the path and refuse anything outside the allowed folder."],
  ["CWE-434", "uploads accepted without checks", true, "\\buploads?\\b[^.]{0,60}\\b(?:any (?:file|type)|without (?:check|validat|restrict|scan)\\w*|unrestricted)|\\bunrestricted (?:file )?uploads?\\b", "Check type and size, rename files and store them outside the web root."],
  ["CWE-916", "weak password hashing", true, "\\bpasswords?\\b[^.]{0,60}\\b(?:md5|sha-?1|sha-?256|unsalted)\\b|\\b(?:md5|sha-?1|unsalted)\\b[^.]{0,40}\\bpasswords?\\b", "Use Argon2id, scrypt or bcrypt with a salt for each password."],
  ["CWE-307", "no limit on login attempts", false, "\\b(?:no|without|lacks?|missing|unlimited)\\b[^.]{0,30}\\b(?:rate[- ]limit\\w*|lockout|throttl\\w*|login attempts|brute[- ]force protection)", "Limit attempts by account and address."],
  ["CWE-308", "no second factor on a sensitive account", false, "\\b(?:no|without|lacks?|missing|disabled?)\\b[^.]{0,20}\\b(?:mfa|2fa|two-factor|multi-?factor)", "Turn on two-factor sign-in, with an app or a security key."],
  ["CWE-613", "sessions or tokens that don't expire", false, "\\b(?:sessions?|tokens?|cookies?|links?)\\b[^.]{0,30}\\b(?:never expires?|(?:don't|do not|doesn't|does not) expire|no expir\\w*|without (?:an )?expir\\w*)", "Give them a short life and revoke them at sign-out."],
  ["CWE-1004", "cookies readable by scripts", false, "\\b(?:without|no|missing|lacks?|not)\\b[^.]{0,30}\\bhttp-?only\\b|\\bhttp-?only\\b[^.]{0,15}\\b(?:missing|off|false|not set)", "Set HttpOnly on session cookies."],
  ["CWE-614", "cookies sent without the Secure flag", false, "\\bcookies?\\b[^.]{0,50}\\b(?:without|no|missing|lacks?|not)\\b[^.]{0,30}\\bsecure\\b", "Set Secure on session cookies."],
  ["CWE-319", "data sent without encryption", true, "\\b(?:over|using|uses|via) (?:plain |unencrypted )?http\\b(?!s)|\\b(?:ftp|telnet)\\b[^.]{0,40}\\b(?:send|upload|log ?in|transfer|manage)|\\bwithout (?:tls|https|ssl)\\b", "Serve it over TLS only."],
  ["CWE-295", "certificate checks turned off", true, "\\b(?:disabl\\w*|skip\\w*|ignor\\w*|turn\\w* off)\\b[^.]{0,30}\\b(?:certificates?|tls|ssl)\\b|\\bcertificates?\\b[^.]{0,30}\\b(?:isn't|is not|aren't|are not|never) (?:checked|verified|validated)", "Verify certificates and pin a private authority if you need one."],
  ["CWE-732", "storage or files open to everyone", true, "\\b(?:public(?:ly)?|world)[- ](?:readable|writable|accessible|open)\\b|\\b(?:bucket|storage|container|folder|share|database)\\b[^.]{0,25}\\b(?:is|set to|left|are) public(?:ly)?\\b|\\bchmod\\s+(?:-R\\s+)?0?777\\b|\\bshared storage\\b", "Make it private and grant access by role."],
  ["CWE-942", "any site may read responses", false, "\\bcors\\b[^.]{0,40}(?:\\*|\\ball origins\\b|\\bany origin\\b|\\bwildcard\\b)|access-control-allow-origin\\s*:?\\s*\\*", "List the allowed origins."],
  ["CWE-284", "a service open to the whole internet", true, "\\b0\\.0\\.0\\.0/0\\b|\\b(?:database|redis|mongo\\w*|elasticsearch|ssh|rdp|port \\d+|admin (?:panel|console))\\b[^.]{0,40}\\b(?:exposed|open|reachable)\\b[^.]{0,20}\\b(?:internet|public|world|everyone)", "Put it behind a private network or an allow list."],
  ["CWE-494", "code downloaded and run without a check", true, "\\b(?:curl|wget)\\b[^\\n;]*\\|\\s*(?:sudo\\s+)?(?:ba|z)?sh\\b|\\bADD\\s+http:\\/\\/\\S+", "Fetch over HTTPS and verify a pinned checksum before running it."],
  ["CWE-250", "runs with more rights than it needs", false, "\\bUSER\\s+root\\b|\\b(?:runs?|running) as (?:root|administrator)\\b|\\bprivileged\\s*[:=]\\s*true\\b|--privileged\\b", "Run it as an unprivileged user."],
  ["CWE-1104", "software past its end of support", false, "\\b(?:ubuntu:1[0-8]\\.\\d+|debian:(?:[789]|10)\\b|centos:[678]\\b|python:(?:2|3\\.[0-8])\\b|node:(?:\\d|1[0-8])\\b|php:[57]\\.\\d)|\\b(?:end[- ]of[- ](?:life|support)|no longer (?:patched|supported|maintained)|unsupported version)\\b", "Move to a release that still gets security fixes."],
  ["CWE-489", "debug mode left on in production", false, "\\bdebug(?:ging)?(?: mode)?\\b[^.]{0,30}\\b(?:on|enabled|true)\\b[^.]{0,30}\\b(?:prod\\w*|live)|\\b(?:prod\\w*|live)\\b[^.]{0,40}\\bdebug(?:ging)?(?: mode)?\\b[^.]{0,20}\\b(?:on|enabled|true)\\b", "Turn it off outside development."],
].map(([id, title, serious, pattern, fix]) => ({ id, title, serious, pattern: new RegExp(pattern, "i"), fix }));

// "never stored in plain text" is the opposite of a weakness.
const DENIED = /\b(?:no|not|never|isn't|aren't|don't|doesn't|avoids?|prevents?|blocks?|protects? against|instead of|no longer)\b[^.;]{0,25}$/i;
const OWN_NO = /^\W*(?:no|not|never|without|missing|lacks?|doesn't|does not)\b/i;

export function reviewWords(text) {
  const found = RULES.filter(({ pattern }) => {
    const hit = text.match(pattern);
    if (!hit) return false;
    const before = text.slice(Math.max(0, hit.index - 45), hit.index);
    const inside = hit[0].match(/\b(?:never|not|isn't|aren't) (?:\w+ ){0,2}(?:in|as|over|to|stored|logged|written|kept)\b/i);
    return !(DENIED.test(before) && !OWN_NO.test(hit[0])) && !inside;
  }).sort((a, b) => b.serious - a.serious);
  if (found.length === 0) return null;
  const verdict = found[0].serious ? "Insecure" : "Needs changes";
  const count = `${found.length} ${found.length === 1 ? "weakness" : "weaknesses"}`;
  const summary = `${found.slice(0, 5).map(({ id, title, fix }) => `${id}, ${title}: ${fix[0].toLowerCase()}${fix.slice(1).replace(/\.$/, "")}`).join("; ")}.`;
  return { kind: "description", verdict, vulnerability_count: found.length, issues: found.map(({ id }) => id), summary: `${count} found. ${summary}`, source: "pattern checks", answer: `${verdict}. ${count} found. ${summary} I matched your text against known weakness patterns.` };
}
