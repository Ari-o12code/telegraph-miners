import { sayLength } from "../../lib/duration.js";

const num = (text) => Number(text.replaceAll(",", ""));
const RATE = /(?:(?:error|failure|5xx)[- ]rate|errors?|failures?)[^.%\n]{0,30}?(\d+(?:\.\d+)?)\s*%|(\d+(?:\.\d+)?)\s*%[^.\n]{0,25}?\b(?:errors?|fail\w*|5xx)\b/i;
const GOOD_RATE = /(?:success|availability|uptime)[^.%\n]{0,30}?(\d+(?:\.\d+)?)\s*%|(\d+(?:\.\d+)?)\s*%[^.\n]{0,25}?\b(?:success\w*|succeed\w*|availab\w*|ok)\b/i;
const COUNT = /(\d[\d,]*)\s*(?:of|out of|\/)\s*(?:the\s+)?(?:last\s+)?(\d[\d,]*)\s+(?:\w+\s+){0,2}(?:requests?|calls?|checks?|probes?)/i;
const LATENCY = /(?:latency|response times?|p9[059]|respond\w*|answers?|took|takes|taking)[^.\n]{0,30}?(\d[\d,]*(?:\.\d+)?)\s*(ms|milliseconds?|s|secs?|seconds?)\b/i;
const CODE = /\b(?:http|status(?: code)?|return(?:s|ed|ing)?|code|got|with|responds?|gave)\s+(?:an?\s+|http\s+|status\s+|code\s+)*([1-5]\d\d)\b/i;
const FAIL = /\b(?:fail\w*|errors?|time\w* ?outs?|5\d\d|5xx)\b/i;

// Judge an API from figures given in the question: error rate, latency and status code.
export function judgeFigures(text) {
  const counted = text.match(COUNT);
  let rate = null;
  if (counted && num(counted[2]) > 0 && num(counted[1]) <= num(counted[2])) {
    const around = text.slice(Math.max(0, counted.index - 25), counted.index + counted[0].length + 30);
    rate = (FAIL.test(around) ? num(counted[1]) : num(counted[2]) - num(counted[1])) / num(counted[2]) * 100;
  }
  const said = text.match(RATE);
  const good = text.match(GOOD_RATE);
  if (rate === null && said) rate = Number(said[1] ?? said[2]);
  if (rate === null && good) rate = 100 - Number(good[1] ?? good[2]);
  const slow = text.match(LATENCY);
  const ms = slow ? num(slow[1]) * (/^m/i.test(slow[2]) ? 1 : 1000) : null;
  const code = Number(text.match(CODE)?.[1]) || null;
  if (rate === null && ms === null && code === null) return null;
  const down = (rate ?? 0) >= 50 || (rate === null && code >= 500);
  const poor = (rate ?? 0) >= 1 || (ms ?? 0) >= 2000 || (rate === null && code === 429);
  const status = down ? "down" : poor ? "degraded" : "healthy";
  const facts = [
    code ? `it returned HTTP ${code}${code >= 500 ? ", a server error" : code === 429 ? ", its rate limit" : code >= 400 ? ", which means the server runs but refused that call" : ""}` : "",
    rate !== null ? `${Number(rate.toFixed(2))}% of calls failed${rate >= 1 ? ", over the usual limit of 1%" : ", within the usual limit of 1%"}` : "",
    ms !== null ? `it took ${ms < 1000 ? `${ms} ms` : sayLength(ms / 1000)}${ms >= 2000 ? ", which is slow" : ""}` : "",
  ].filter(Boolean);
  return { healthy: status === "healthy", status, status_code: code, latency_ms: ms, error_rate_pct: rate === null ? null : Number(rate.toFixed(3)), facts: `${facts.join(", and ")}.`.replace(/^./, (letter) => letter.toUpperCase()) };
}
