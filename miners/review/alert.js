// Whether a reported alert covers the version in use, from the affected range that the request states.
const VERSION = "v?(\\d+(?:\\.\\d+)*(?:[-.]?[a-z]+\\d*)?)";
const HIGH = new RegExp(`(<=|up to,? (?:but )?(?:not including|excluding)|up to(?:,? and including|,? including)?|through|<|before|prior to|below|earlier than|older than|less than|lower than|fixed in|patched in)\\s*(?:versions?\\s*)?${VERSION}|(?:versions?\\s*)?${VERSION}\\s*(?:and|or)\\s*(?:earlier|below|older|lower|prior)`, "gi");
const LOW = new RegExp(`(>=|from|since|starting (?:with|at|from)|after|>)\\s*(?:versions?\\s*)?${VERSION}`, "gi");
const SPAN = new RegExp(`\\b${VERSION}\\s*(?:to|through|-|–)\\s*${VERSION}`, "gi");
const ALERT = /\b(?:alerts?|findings?|advisor(?:y|ies)|flag(?:s|ged)?|report(?:s|ed)?|scan(?:s|ner)?|dependabot|snyk|trivy|grype|renovate|cve-\d|ghsa|affected)\b/i;
const ASKS = /\b(?:valid|true positive|false positive|false alarm|genuine|real|appl(?:y|ies)|affected|vulnerable|correct|accurate|legit(?:imate)?|act on|dismiss|suppress|ignore)\b[^.!]*\??/i;

export function compare(a, b) {
  const parts = (text) => text.toLowerCase().replace(/^v/, "").split(/[.-]/).flatMap((part) => part.match(/\d+|[a-z]+/g) ?? []);
  const [left, right] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const [x, y] = [left[i] ?? "0", right[i] ?? "0"];
    if (x === y) continue;
    const [numberX, numberY] = [/^\d/.test(x), /^\d/.test(y)];
    // A letter part marks a test release, which comes before the plain one.
    if (numberX !== numberY) return numberX ? 1 : -1;
    return (numberX ? Number(x) - Number(y) : x.localeCompare(y)) < 0 ? -1 : 1;
  }
  return 0;
}

// Every range stated, as { low, high, inclusive }. A low bound joins the high bound that follows it.
export function rangesIn(text) {
  const spans = [...text.matchAll(SPAN)].filter(([whole]) => whole.includes(".")).map((match) => ({ at: match.index, end: match.index + match[0].length, low: match[1], high: match[2], inclusive: true }));
  const free = (match) => !spans.some(({ at, end }) => match.index < end && match.index + match[0].length > at);
  const lows = [...text.matchAll(LOW)].filter(free).map((match) => ({ at: match.index, low: match[2], open: /^(?:after|>)$/i.test(match[1]) }));
  const highs = [...text.matchAll(HIGH)].filter(free).map((match) => ({ at: match.index, high: match[2] ?? match[3], inclusive: !match[1] || /^(?:<=|up to(?!.*(?:not|excl))|through)/i.test(match[1]) }));
  const used = new Set();
  const joined = highs.map((high) => {
    const low = lows.filter((one) => one.at < high.at && high.at - one.at < 40 && !used.has(one)).at(-1);
    if (low) used.add(low);
    return { low: low?.low ?? null, open: low?.open, high: high.high, inclusive: high.inclusive };
  });
  return [...spans.map(({ low, high, inclusive }) => ({ low, high, inclusive })), ...joined, ...lows.filter((one) => !used.has(one)).map(({ low, open }) => ({ low, open, high: null }))];
}

const covers = (version, { low, open, high, inclusive }) => {
  if (low && (open ? compare(version, low) <= 0 : compare(version, low) < 0)) return false;
  return !high || (inclusive ? compare(version, high) <= 0 : compare(version, high) < 0);
};
const say = ({ low, open, high, inclusive }) => (low && high ? `${open ? "after" : "from"} ${low} ${inclusive ? "through" : "up to but not including"} ${high}` : high ? `${inclusive ? "up to and including" : "before"} ${high}` : `${open ? "after" : "from"} ${low} on`);

// The verdict on the alert put ahead of the package's own record, or the record alone when no range is stated.
export function weighAlert(found, { name, version }, text) {
  if (found.kind !== "package" || !version || !ALERT.test(text) || !ASKS.test(text)) return found;
  // The version in use stands beside the package's name and is no bound.
  const plain = (one) => one.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
  const rest = text.replaceAll(new RegExp(`${plain(name)}(?:\\s*(?:==|@|:)\\s*|\\s+(?:version\\s+)?)v?${plain(version)}(?![\\d.]*\\d)`, "gi"), " ");
  const ranges = rangesIn(rest);
  if (!ranges.length) return found;
  const hit = ranges.find((range) => covers(version, range));
  const stated = ranges.map(say).join(", or ");
  const fix = hit?.high && !hit.inclusive ? ` Update to ${hit.high} or later.` : hit ? " Update to a version outside that range." : "";
  const others = found.vulnerability_count ? ` ${found.source} lists ${found.vulnerability_count} known ${found.vulnerability_count === 1 ? "vulnerability" : "vulnerabilities"} in ${name} ${version} altogether.` : ` ${found.source} lists no known vulnerability in ${name} ${version}.`;
  const lead = hit ? `Yes, the alert is valid, a true positive. ${name} ${version} is inside the affected range, ${stated}. Where it runs doesn't change that.${fix}` : `No, the alert is not valid here, a false positive. ${name} ${version} is outside the affected range, ${stated}.`;
  return { ...found, verdict: hit ? "Insecure" : "Secure", vulnerability_count: hit ? 1 : 0, summary: `${lead}${others}`, answer: `${lead}${others}` };
}
