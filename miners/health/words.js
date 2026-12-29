// Judge an API from a result that someone else measured and put into words.
// The failures are the ones that common tools such as curl report, and the good states are what health pages return.
const FAILURES = [
  [/\bconnection (?:was )?refused|\beconnrefused/i, "the connection was refused, so nothing is listening there"],
  [/\bconnection (?:was )?reset|\beconnreset|\bempty reply|\bsocket hang ?up|\bbroken pipe/i, "the connection broke before an answer came"],
  [/\b(?:could ?n[o']t|cannot|can't|failed to|unable to) resolve|\bnxdomain|\benotfound|\bdns (?:error|failure|lookup failed)|\bname not (?:found|resolved)/i, "its name could not be found in DNS"],
  [/\b(?:ssl|tls|certificate|handshake)\b[^.\n]{0,40}\b(?:errors?|fail\w*|invalid|expired|mismatch|problem|untrusted|self-signed)|\b(?:invalid|expired|untrusted|self-signed) (?:ssl |tls )?certificate/i, "its secure connection failed, so clients will refuse it"],
  [/\btimed? ?out|\btimeouts?\b|\bno (?:response|answer|reply)\b|\b(?:did|does)(?: not|n't) (?:respond|answer|reply)|\bhangs?\b|\bunreachable|\bno route to host/i, "it gave no answer in time"],
  [/\b(?:bad gateway|service unavailable|internal server error|gateway timeout)\b/i, "it returned a server error"],
];
const STATE = /["']?\b(?:status|state|health)["']?\s*(?:[:=]|\bis\b|\bof\b)\s*["']?(up|ok|okay|healthy|pass(?:ing|ed)?|green|operational|available|down|fail(?:ing|ed|ure)?|unhealthy|critical|red|error|out_of_service|unavailable|degraded|warn(?:ing)?|yellow|amber|partial)\b/gi;
const FLAG = /["']?\b(ready|healthy|ok|alive|live|success|available)\b["']?\s*[:=]\s*["']?(true|false)\b/gi;
const GOOD = /^(?:up|ok|okay|healthy|pass\w*|green|operational|available)$/i;
const POOR = /^(?:degraded|warn\w*|yellow|amber|partial)$/i;
const REPORTED = /(?:->|=>|→)|\b(?:results?|returned|returns|response was|replied|reports?|reported|shows?|showed|says?|said|output|logs?|gives?|gave|got|gets?|getting|fails? with|failed with|ends? (?:with|in)|curl|probes?|(?:health|status) (?:page|check|endpoint)s?)\b/i;

export function judgeWords(text) {
  if (!REPORTED.test(text) && !/["'][a-z_]+["']\s*:/i.test(text)) return null;
  const clean = text.replace(/\b(?:no|without(?: any)?|zero) (?:errors?|timeouts?|failures?)\b/gi, " ");
  const failed = FAILURES.filter(([pattern]) => pattern.test(clean)).map(([, meaning]) => meaning);
  const states = [...clean.matchAll(STATE)].map(([, word]) => word.toLowerCase());
  for (const [, name, value] of clean.matchAll(FLAG)) states.push(value === "true" ? "healthy" : `not ${name.toLowerCase()}`);
  const bad = states.filter((word) => !GOOD.test(word) && !POOR.test(word));
  const poor = states.filter((word) => POOR.test(word));
  if (!failed.length && !states.length) return null;
  const status = failed.length || bad.length ? (states.length > 1 && GOOD.test(states[0]) ? "degraded" : "down") : poor.length ? "degraded" : "healthy";
  const facts = failed.length ? `${failed.slice(0, 2).join(", and ")}.`.replace(/^./, (letter) => letter.toUpperCase()) : `It reports itself as ${[...new Set(status === "healthy" ? states : [...bad, ...poor])].slice(0, 3).join(" and ")}.`;
  return { healthy: status === "healthy", status, status_code: null, latency_ms: null, error_rate_pct: null, facts };
}
