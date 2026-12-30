// Reads build and test results that a caller wrote into the question. Runs nothing.
const EXIT = /\b(?:exit(?:ed|s)?(?:[\s-]+(?:code|status|with|rc))*|rc|return(?:ed|s)?\s+(?:code|status)(?:\s+code)?)\s*(?:=|:|is|was)?\s*(\d{1,3})\b/gi;
const PASSED = /\b(\d{1,7})\s+(?:tests?\s+|checks?\s+|specs?\s+)?(?:pass(?:ed|ing|es)?|succeeded)\b|\bpass(?:ed|ing)?\s*[:=]\s*(\d{1,7})\b/gi;
const FAILED = /\b(\d{1,7})\s+(?:tests?\s+|checks?\s+|specs?\s+)?(?:fail(?:ed|ing|ures?)?|errors?|errored)\b|\b(?:fail(?:ed|ing|ures?)?|errors?)\s*[:=]\s*(\d{1,7})\b/gi;
const ALL_PASS = /\b(?:all|100%)\s+(?:of\s+)?(?:the\s+)?(?:\d+\s+)?(?:tests?|checks?|specs?|suites?)?\s*(?:pass(?:ed|es)?|succeeded|green)\b/i;
const NAMED = /([A-Za-z_][\w.:/[\]-]{2,80}?)["'`]?\s*(?::|=|->|=>|→|\()?\s*\b(pass(?:ed|es|ing)?|ok|success(?:ful)?|green|fail(?:ed|s|ing)?|error(?:ed)?|broken|red)\b/gi;
const NOT_NAMES = /^(?:all|and|the|test|tests|check|checks|suite|suites|build|builds|run|runs|spec|specs|result|results|status|ci|was|is|are|were|it|that|which|then|now|before|after|baseline|previously|previous|current|last|not|no|did|does|exit|code|with|but|still|has|have|to|from|of|on|in|verdict|patch|patched|change|main|head|commit|pull|request|or|if|whether|be)$/i;
const ASKED = /\b(?:whether|if|which|what|why|should|must|expect(?:ed)?|until|unless|make sure|ensure)\b[^.;:`\n]{0,60}$|\b(?:has|have|did|does|is|are|was|were)\s+(?:the\s+)?$/i;
const SUBJECT = "\\b(?:build|compilation|suite|tests?|checks?|job|pipeline)\\s+(?:has\\s+|have\\s+|was\\s+)?";
const WORD_PASS = new RegExp(`${SUBJECT}(?:succeeded|successful|passed)\\b`, "i");
const WORD_FAIL = new RegExp(`${SUBJECT}(?:failed|timed out|crashed)\\b|(?:^|[\\s,;])--- FAIL|(?:^|[\\s,;])FAIL\\s+[\\w./-]+|\\bpatch (?:failed|does(?: no|n')t apply)\\b|\\bmerge conflicts?\\b(?! (?:was|were) resolved)|\\b(?:Syntax|Type|Reference|Name|Import|Attribute|Assertion)Error\\b|\\bcompil(?:er|ation) errors?\\b|\\bsegmentation fault\\b|\\bpanic: `, "i");
const WAITING = /\b(?:still (?:running|pending|queued|in progress)|(?:not|n't) (?:yet )?(?:finished|completed?)|in progress|awaiting (?:ci|checks?))\b/i;

const sum = (text, pattern) => {
  let total = null;
  for (const match of text.matchAll(pattern)) {
    if (ASKED.test(text.slice(0, match.index))) continue;
    total = (total ?? 0) + Number(match[1] ?? match[2]);
  }
  return total;
};

const says = (text, pattern) => {
  const match = pattern.exec(text);
  return match !== null && !ASKED.test(text.slice(0, match.index));
};

export function readResults(text) {
  const exits = [...text.matchAll(EXIT)].filter((match) => !ASKED.test(text.slice(0, match.index))).map((match) => Number(match[1]));
  const named = new Map();
  for (const [, name, word] of text.matchAll(NAMED)) {
    if (!NOT_NAMES.test(name)) named.set(name, /^(?:pass|ok|success|green)/i.test(word));
  }
  return {
    exits,
    passed: sum(text, PASSED),
    failed: sum(text, FAILED),
    allPass: says(text, ALL_PASS),
    wordPass: says(text, WORD_PASS),
    wordFail: says(text, WORD_FAIL),
    named,
  };
}

const list = (names) => names.slice(0, 3).join(", ") + (names.length > 3 ? ` and ${names.length - 3} more` : "");

// A failure anywhere decides. A pass needs an exit code, a count or plain words saying so.
export function judge({ exits, passed, failed, allPass, wordPass, wordFail, named }) {
  const seen = [];
  if (exits.length > 0) seen.push(`exit code ${[...new Set(exits)].join(" and ")}`);
  if (passed !== null) seen.push(`${passed} passed`);
  if (failed !== null) seen.push(`${failed} failed`);
  const broken = [...named].filter(([, ok]) => !ok).map(([name]) => name);
  if (exits.some((code) => code !== 0) || failed > 0 || (wordFail && failed !== 0)) return { outcome: "failure", seen: seen.join(", ") || "the text says it failed", broken };
  if (exits.length > 0 || passed > 0 || allPass || wordPass) return { outcome: "success", seen: seen.join(", ") || "the text says it passed", broken: [] };
  return null;
}

export function patchFromText(text) {
  const verdict = judge(readResults(text));
  if (WAITING.test(text) && verdict?.outcome !== "failure") return { passed: null, conclusion: "pending", commit: "not given", pipeline: "results written in the question", failing_checks: [], answer: "Not yet. The run you describe is still going, so it has neither passed nor failed. I read it as given and ran nothing." };
  if (!verdict) return null;
  const passed = verdict.outcome === "success";
  return {
    passed,
    conclusion: verdict.outcome,
    commit: "not given",
    pipeline: "results written in the question",
    failing_checks: verdict.broken.slice(0, 20),
    answer: `${passed ? "Yes. The results you sent show a pass" : "No. The results you sent show a failure"}: ${verdict.seen}. I read them as given and ran nothing.`,
  };
}

const BEFORE = /\b(?:before|baseline|base(?: run| build)?|previous(?:ly)?(?: run| build)?|prior(?: run| build)?|last green(?: run| build)?|old(?: run| build)?|on main)\b/i;
const AFTER = /\b(?:after(?:wards)?|now|current(?:ly)?(?: run| build)?|candidate|patched|new(?: run| build)?|target(?: run| build)?|with (?:the|this) (?:change|patch)|on (?:the )?(?:branch|head))\b/i;

function split(text) {
  const before = BEFORE.exec(text);
  const after = AFTER.exec(text);
  if (!before || !after) return null;
  return before.index < after.index
    ? [text.slice(before.index, after.index), text.slice(after.index)]
    : [text.slice(before.index), text.slice(after.index, before.index)];
}

const total = ({ passed, failed }) => (passed === null || failed === null ? null : passed + failed);

const WORSE_UP = /\b(?:latency|(?:response|load|build|run|start(?:up)?|execution|query|cold start) ?times?|duration|runtime|p(?:50|90|95|99)|memory|heap|rss|cpu|errors?(?: rate)?|error rates?|crash\w*|failures?|timeouts?|bundle size|binary size|size|cost|allocations?|loss|rmse|mae|wer)\b/i;
const WORSE_DOWN = /\b(?:throughput|requests per second|rps|qps|tps|fps|accuracy|precision|recall|f1|auc|coverage|hit rate|success rate|uptime|availability|conversion|score|bleu)\b/i;
const UNIT = String.raw`\s*(ms|milliseconds?|s|secs?|seconds?|min(?:ute)?s?|%|percent|kb|mb|gb|mib|gib|rps|qps|tps|fps|req\/s)?`;
const FIGURE = String.raw`(\d+(?:,\d{3})*(?:\.\d+)?)`;
const SHIFTS = [new RegExp(String.raw`\bfrom ${FIGURE}${UNIT}(?: \([^)]*\))? to ${FIGURE}${UNIT}`, "i"), new RegExp(String.raw`\b(?:before|baseline|previous(?:ly)?|old|was)\b[^\d.;]{0,30}${FIGURE}${UNIT}\b[^\d]{0,60}?\b(?:after|now|new|current(?:ly)?|candidate)\b[^\d.;]{0,30}${FIGURE}${UNIT}`, "i"), new RegExp(String.raw`${FIGURE}${UNIT} (?:before|baseline)\b[^\d]{0,40}${FIGURE}${UNIT} (?:after|now)\b`, "i")];
const SCALE = { ms: 0.001, millisecond: 0.001, s: 1, sec: 1, second: 1, min: 60, minute: 60, kb: 1e3, kib: 1e3, mb: 1e6, mib: 1e6, gb: 1e9, gib: 1e9 };
const inBase = (value, unit) => value * (SCALE[unit?.toLowerCase().replace(/(?<=.{2})s$/, "")] ?? 1);
const familyOf = (unit) => (!unit ? "" : /^(?:m?s|milli|sec|min)/i.test(unit) ? "time" : /b$/i.test(unit) ? "size" : /^(?:%|p)/i.test(unit) ? "share" : "rate");

// One measured figure before and after, against the limit in the text or a tenth.
function measured(text) {
  const names = [text.match(WORSE_UP), text.match(WORSE_DOWN)];
  const shift = SHIFTS.map((pattern) => text.match(pattern)).find(Boolean);
  if (!shift || Boolean(names[0]) === Boolean(names[1])) return null;
  const [, a, unitA, b, unitB] = shift;
  if (unitA && unitB && familyOf(unitA) !== familyOf(unitB)) return null;
  const [then, now] = [[a, unitA ?? unitB], [b, unitB ?? unitA]].map(([digits, unit]) => inBase(Number(digits.replaceAll(",", "")), unit));
  if (!(then > 0)) return null;
  const move = ((now - then) / then) * 100;
  const worse = names[0] ? move : -move;
  const given = text.match(/(\d+(?:\.\d+)?)\s*(?:%|percent)\s*(?:\w+ ){0,2}(?:threshold|budget|tolerance|limit|margin)|(?:threshold|budget|tolerance|limit|margin|more than|over|within|exceeds?)\s*(?:is|of|:|=)?\s*(\d+(?:\.\d+)?)\s*(?:%|percent)/i);
  const limit = given ? Number(given[1] ?? given[2]) : null;
  const verdict = limit !== null ? (worse > limit ? "fail" : "pass") : worse > 10 ? "fail" : worse <= 5 ? "pass" : "inconclusive";
  const tail = (unit) => (!unit ? "" : /^(?:%|percent)$/i.test(unit) ? "%" : ` ${unit}`);
  return { verdict, summary: `${(names[0] ?? names[1])[0]} went from ${a}${tail(unitA ?? unitB)} to ${b}${tail(unitB ?? unitA)}, a ${Number(Math.abs(move).toFixed(1))}% ${move >= 0 ? "rise" : "fall"}${worse > 0 ? ", which is worse" : worse < 0 ? ", which is better" : ""}${limit === null ? (verdict === "pass" && worse > 0 ? " but small enough to be noise" : "") : `, ${verdict === "fail" ? "past" : "inside"} the ${limit}% limit`}.` };
}

export function regressionFromText(text) {
  const parts = split(text);
  const outcome = (verdict, regression_found, failing_tests, summary) => ({
    regression_found, verdict, failing_tests: failing_tests.slice(0, 20), commit: "not given", summary: `${summary} I read the results as given and ran nothing.`,
    answer: `${{ pass: "No", fail: "Yes", inconclusive: "Can't tell" }[verdict]}. ${summary} I read the results as given and ran nothing.`,
  });
  if (parts) {
    const [before, after] = parts.map(readResults);
    const broke = [...after.named].filter(([name, ok]) => !ok && before.named.get(name) === true).map(([name]) => name);
    if (broke.length > 0) return outcome("fail", true, broke, `${list(broke)} passed before and ${broke.length === 1 ? "fails" : "fail"} now.`);
    const failing = [...after.named].filter(([, ok]) => !ok).map(([name]) => name);
    if (after.named.size > 0 && failing.every((name) => before.named.get(name) === false)) {
      return outcome("pass", false, [], failing.length === 0 ? "Every test named in the later results passes." : `${list(failing)} still ${failing.length === 1 ? "fails" : "fail"}, as before.`);
    }
    const [then, now] = [judge(before), judge(after)];
    if (now?.outcome === "success") return outcome("pass", false, [], `The later results show no failure (${now.seen}).`);
    if (then?.outcome === "success" && now?.outcome === "failure" && !(total(after) > total(before) && total(before) !== null)) {
      return outcome("fail", true, now.broken, `The earlier results were clean (${then.seen}) and the later ones are not (${now.seen}).`);
    }
    if (total(before) !== null && total(before) === total(after) && after.failed > before.failed) {
      return outcome("fail", true, now.broken, `Failures rose from ${before.failed} to ${after.failed} across the same ${total(after)} tests.`);
    }
    if (now?.outcome === "failure") return outcome("inconclusive", null, [], `The later results fail (${now.seen}), but the two sets don't show which of those tests passed before.`);
  }
  // An HTTP call that worked before and errors now, or a failure that was there already.
  const codes = [...text.matchAll(/\b(?:return(?:s|ed)?|responds? with|responded with|gives?|gave|status|HTTP)\s+(?:an? )?(?:HTTP )?([1-5]\d\d)\b/gi)].map(([, code]) => Number(code));
  if (codes.length === 2 && /\b(?:after|now|same|upgrad\w*|since|new)\b/i.test(text) && codes[0] < 400 && codes[1] >= 400) return outcome("fail", true, [], `The same call answered ${codes[0]} before and answers ${codes[1]} now.`);
  if (/\b(?:was|were|already)\s+(?:\w+ )?(?:red|failing|broken|flaky|fail(?:s|ed)?)\b.{0,120}\b(?:still|also|same)\b|\bpre-?existing (?:failures?|bugs?)\b/i.test(text) && !/\bnew(?:ly)? fail/i.test(text)) return outcome("pass", false, [], "What fails now failed before the change too, so the change didn't break it.");
  const figure = measured(text);
  if (figure) return outcome(figure.verdict, { pass: false, fail: true }[figure.verdict] ?? null, [], figure.summary);
  const single = judge(readResults(text));
  if (single?.outcome === "success") return outcome("pass", false, [], `The results you sent show no failure (${single.seen}).`);
  if (single) return outcome("inconclusive", null, [], `The results you sent show a failure (${single.seen}), but nothing about how it did before the change.`);
  return null;
}
