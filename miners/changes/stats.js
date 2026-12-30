import { MODEL_NAME, ask, clean } from "../../lib/model.js";

const NUMBER = String.raw`[-+]?\d+(?:,\d{3})*(?:\.\d+)?(?:e[-+]?\d+)?`;
const LIST = new RegExp(String.raw`\s*(?:values?|data)?\s*(?:=|:|are|is|of)?\s*[[({]?\s*(${NUMBER}(?:\s*(?:,|;|\s|and)\s*${NUMBER}){2,})`, "i");
const TERMS = /\b(?:OLS|least squares|linear (?:model|fit)|(?:linear|multiple|polynomial|logistic|ridge|lasso|poisson|quantile|time[- ]series|statistical) regressions?|logistic|ridge|lasso|poisson|r[- ]?squared|r2|coefficients?|slope|intercept|p-?values?|residuals?|predictors?|covariates?|regressors?|multicollinear\w*|heterosceda\w*|autocorrelat\w*|standard errors?|(?:train(?:ing)?|test|validation) (?:set|data|folds?|split)|cross-?validat\w*|overfit\w*|line of best fit|confidence interval|dependent variable|scaler|imput\w+|feature selection)\b|R²|\bregress(?:es|ed|ing|ion)? (?:of \S+ )?(?:on|model|line|equation|analysis)\b/i;
const SOFTWARE = /\b(?:commit|pull request|PR ?#?\d|build|pipeline #|CI\b|deploy\w*|release|version \d|unit tests?|test suite|\d+ (?:tests? )?(?:passed|failed)|exit code|endpoint|latency|p9[59]|merge)\b/i;

// Statistics, and not a change to software that may have broken something.
export const isStatistics = (text) => TERMS.test(text) && !SOFTWARE.test(text);

const toNumber = (text) => Number(text.replace(/,(?=\d{3}\b)/g, ""));
const show = (value) => String(Number(value.toFixed(Math.abs(value) >= 100 ? 2 : 4)));

export function pointsIn(text) {
  const pairs = [...text.matchAll(new RegExp(String.raw`\(\s*(${NUMBER})\s*[,;]\s*(${NUMBER})\s*\)`, "gi"))].map(([, x, y]) => [toNumber(x), toNumber(y)]);
  if (pairs.length > 2) return pairs;
  const list = (name) => {
    for (const { index, 0: whole } of text.matchAll(new RegExp(String.raw`(?<![\w-])${name}(?![\w-])`, "gi"))) {
      const found = text.slice(index + whole.length).match(LIST);
      if (found?.index === 0) return found[1].match(new RegExp(NUMBER, "gi")).map(Number);
    }
    return null;
  };
  const [x, y] = [list("x"), list("y")];
  return x && y && x.length === y.length && x.length > 2 && [...x, ...y].every(Number.isFinite) ? x.map((value, i) => [value, y[i]]) : null;
}

export function fit(points) {
  const n = points.length;
  const mean = (at) => points.reduce((sum, point) => sum + point[at], 0) / n;
  const [mx, my] = [mean(0), mean(1)];
  const total = (left, right) => points.reduce((sum, point) => sum + (point[left] - [mx, my][left]) * (point[right] - [mx, my][right]), 0);
  const [xx, xy, yy] = [total(0, 0), total(0, 1), total(1, 1)];
  if (!(xx > 0)) return null;
  const slope = xy / xx;
  return { n, slope, intercept: my - slope * mx, r2: yy > 0 ? (xy * xy) / (xx * yy) : 1 };
}

const claimed = (text, name) => { const found = text.match(new RegExp(String.raw`(?:${name})(?:\s+(?:value|coefficient|estimate))?\s*(?:\([^)]*\))?\s*(?:is|was|of|=|:|equals|as|to be|comes to|about|around|approximately|roughly|\s)+\s*(${NUMBER})(?!\s*[,;]\s*[-\d])`, "i")); return found ? toNumber(found[1]) : null; };
const PLACES = { slope: "slope|gradient|b1|beta", intercept: "intercept|b0|alpha", r2: "r[- ]?squared|r2|r²" };

function fromPoints(text) {
  const points = pointsIn(text);
  const line = points && fit(points);
  if (!line) return null;
  const { n, slope, intercept, r2 } = line;
  const checks = Object.entries(PLACES).map(([key, name]) => [{ slope: "slope", intercept: "intercept", r2: "R²" }[key], claimed(text, name), line[key]]).filter(([, value]) => value !== null);
  // Right when it matches to the digits it was given with, or within one percent.
  const holds = checks.every(([, value, actual]) => Math.abs(value - actual) <= Math.max(0.005, Math.abs(actual) * 0.01));
  const at = text.match(new RegExp(String.raw`\b(?:when|at|for|if)\s+x\s*(?:=|is|of|equals)?\s*(${NUMBER})`, "i"))?.[1];
  const guess = at === undefined ? "" : ` At x = ${toNumber(at)} the line gives y = ${show(intercept + slope * toNumber(at))}.`;
  const lead = checks.length === 0 ? "" : holds ? `Yes, ${checks.map(([name, value]) => `the ${name} of ${value}`).join(" and ")} ${checks.length > 1 ? "are" : "is"} right. ` : `No, ${checks.map(([name, value, actual]) => `the ${name} is ${show(actual)}${Math.abs(value - actual) <= Math.max(0.005, Math.abs(actual) * 0.01) ? " as stated" : `, not ${value}`}`).join(", and ")}. `;
  return { verdict: checks.length === 0 ? "inconclusive" : holds ? "pass" : "fail", answer: `${lead}Least squares on the ${n} points gives y = ${show(intercept)} ${slope < 0 ? "-" : "+"} ${show(Math.abs(slope))}x, with R² = ${show(r2)}.${guess}` };
}

function fromSummary(text) {
  const [coefficient, error] = [claimed(text, "coefficient|slope|estimate|beta"), claimed(text, "standard error|std\\.? error|s\\.?e\\.?")];
  if (coefficient !== null && error > 0) {
    const t = coefficient / error;
    const [low, high] = [coefficient - 1.96 * error, coefficient + 1.96 * error];
    const real = Math.abs(t) > 1.96;
    return { verdict: "inconclusive", answer: `t = ${show(coefficient)} / ${show(error)} = ${show(t)}, so the coefficient is ${real ? "" : "not "}significant at the 5% level. Its 95% interval is about ${show(low)} to ${show(high)}, which ${real ? "leaves out" : "includes"} zero. In a small sample the cut-off is above 1.96.` };
  }
  const [r2, n, k] = [claimed(text, PLACES.r2), claimed(text, "\\bn\\b|observations|sample size|sample") ?? toNumber(text.match(/(\d[\d,]*) (?:observations|samples|data points|rows)/i)?.[1] ?? "NaN"), claimed(text, "\\bk\\b|\\bp\\b") ?? toNumber(text.match(/(\d+) (?:predictors|regressors|variables|features|covariates)/i)?.[1] ?? "NaN")];
  if (/adjusted/i.test(text) && r2 > 0 && r2 <= 1 && n > k + 1) {
    const adjusted = 1 - ((1 - r2) * (n - 1)) / (n - k - 1);
    return { verdict: "inconclusive", answer: `The adjusted R² is ${show(adjusted)}: 1 - (1 - ${r2}) x (${n} - 1) / (${n} - ${k} - 1). It is lower than R² because it charges for each of the ${k} predictors.` };
  }
  return null;
}

const LEAK = "This is data leakage: a preprocessing step fitted on all the rows takes its means, ranges or choices from the test rows too, so the test score comes out too good and won't hold on new data. Split first, fit the step on the training rows only (in every fold, for example inside a pipeline), then apply it to the test rows.";
// Common faults in how a regression is built or read. The first that fits is told.
const FAULTS = [
  [/\b(?:scal\w+|standardi[sz]\w+|normali[sz]\w+|imput\w+|fill\w*|gaps|mean|median|encod\w+|resampl\w+)\b.{0,160}\b(?:then|afterwards|after that|later)\b.{0,50}\bsplit/i, LEAK],
  [/\b(?:scal\w+|standardi[sz]\w+|normali[sz]\w+|imput\w+|fill\w*|missing values|column means?|encod\w+|pca|feature selection|select\w* features|oversampl\w+|smote|preprocess\w*)\b.{0,160}\b(?:before|prior to|whole|full|entire|all (?:the )?(?:data|rows))\b|\b(?:before|prior to) (?:the )?(?:train|split|cross)/i, LEAK],
  [/\b(?:feature|predictor|column|variable)s?\b.{0,120}\b(?:after the (?:outcome|event|fact)|known only (?:after|later)|derived from the (?:target|outcome|label)|includes? the (?:target|outcome))\b/i, "This is target leakage: a predictor holds information that exists only once the outcome is known. The fit looks excellent and fails in use. Drop that predictor and keep only what is known at prediction time."],
  [/\btime[- ]series\b.{0,160}\b(?:shuffl\w*|random(?:ly)?)\b|\b(?:shuffl\w*|random(?:ly)?)\b.{0,160}\b(?:time[- ]series|dates?|days|months|temporal)\b/i, "A random split of time-ordered data lets the model train on the future and be tested on the past, so the error is understated. Split by date, train on the earlier part and test on the later one, or use rolling validation."],
  [/\bdumm(?:y|ies)\b.{0,140}\b(?:every|each|all)\b|\bone-hot\b.{0,120}\b(?:all|every|intercept)\b/i, "This is the dummy variable trap: a dummy for every category plus an intercept adds up to perfect collinearity, so the coefficients can't be told apart. Drop one category as the baseline, or drop the intercept."],
  [/\bmulticollinear\w*|\bVIF\b|\b(?:highly|strongly) correlated (?:predictors|features|variables|regressors)\b/i, "This is multicollinearity: predictors that move together inflate the standard errors, so single coefficients become unstable and can change sign, while the overall fit and predictions stay about as good. A variance inflation factor above about 5 to 10 is the usual warning. Drop or combine predictors, or use ridge."],
  [/\bheterosceda\w*|\bfunnel\b|\b(?:variance|spread) of (?:the )?(?:residuals|errors)\b.{0,60}\b(?:grows?|increas\w*|chang\w*|widen\w*)\b/i, "This is heteroscedasticity: the error variance changes with the level. The OLS coefficients stay unbiased, but the usual standard errors, p-values and intervals are wrong. Use robust standard errors, weighted least squares or a log transform."],
  [/\bautocorrelat\w*|\bserial(?:ly)? correlat\w*|\bdurbin\b/i, "This is autocorrelation in the errors: neighbouring residuals move together. OLS coefficients are usually still unbiased, but the standard errors are too small and p-values look too good. A Durbin-Watson value near 2 means none. Use Newey-West errors or model the time structure."],
  [/\bextrapolat\w*|\b(?:beyond|outside|far above|far below) the (?:observed |training |data |sample )?(?:range|data)\b/i, "This is extrapolation: the line is only supported inside the range of x that was observed. Beyond it the relation may bend, and the prediction interval widens quickly. Treat such a figure as a guess until there is data there."],
  [/\boverfit\w*|\btrain(?:ing)? (?:r2|r²|r-squared|score|accuracy|error).{0,120}\btest\b/i, "This points to overfitting: a fit much better on the training data than on unseen data has learned noise. Judge it by the test or cross-validated error, and cut predictors, add data or regularise with ridge or lasso."],
  [/\b(?:adds?|adding|added|more) (?:\w+ ){0,3}(?:predictors?|variables?|features?|regressors?)\b.{0,140}(?:r[- ]?squared|r2|R²)|(?:r[- ]?squared|r2|R²).{0,140}\b(?:adds?|adding|added|more) (?:\w+ ){0,3}(?:predictors?|variables?|features?|regressors?)\b/i, "R² never falls when a predictor is added, even a useless one, so a higher R² alone doesn't show a better model. Compare adjusted R², AIC or the error on held-out data."],
  [/\bomit\w*|\bconfound\w*|\bleft out\b|\bcausal?\w*\b|\bcauses?\b|\bproves?\b/i, "A regression coefficient shows association and not cause. A left-out variable that drives both sides biases the coefficient by its own effect times its link to the predictor. A causal reading needs a randomised test, a natural experiment or a well-argued set of controls."],
  [/\boutliers?\b|\bleverage\b|\bcook'?s\b/i, "A single point far out in x can pull the whole line, because least squares squares the errors. Check Cook's distance (above 1, or above 4/n, deserves a look), refit without the point, and report both or use a robust fit."],
  [/\blog(?:arithm\w*)?\b.{0,100}\b(?:coefficient|slope|interpret\w*|dependent|outcome)\b/i, "With a logged outcome, a coefficient b means that one more unit of x changes the outcome by about 100 x (exp(b) - 1) percent. With both sides logged, b is an elasticity: a 1% rise in x goes with a b% change in the outcome."],
  [/\bp-?values?\b/i, "A p-value is the chance of an estimate at least this far from zero if the true coefficient were zero. It isn't the chance that the finding is wrong, and it says nothing about size. Below 0.05 is the usual line, and testing many predictors makes a few pass it by luck."],
  [/(?:r[- ]?squared|r2|R²)/i, "R² is the share of the outcome's variance that the model accounts for in this sample. A high value doesn't show that the model is right, causal or good on new data, and a low one can still hold a real effect. Check the residuals and the held-out error as well."],
];

const plain = (found) => ({ regression_found: { pass: false, fail: true }[found.verdict] ?? null, failing_tests: [], commit: "not given", summary: found.answer, ...found });

// Worked out from the numbers given, with no model.
export const workedOut = (text) => { const found = fromPoints(text) ?? fromSummary(text); return found && plain(found); };
export function faultIn(text) {
  const found = FAULTS.find(([pattern]) => pattern.test(text));
  return found ? plain({ verdict: "inconclusive", answer: found[1] }) : null;
}

const RULES = `You answer a question on statistical regression: how a model is fitted, checked or read. You are an expert who is careful with arithmetic.
- The first sentence is the answer itself: name the fault, the value or the verdict. Then one to three plain sentences with the reason, the working if there are numbers, and the fix.
- Use only the figures given. Never invent data.
Fields: "answer": the full reply. "verdict": "pass" when the text asks to check a claim or method and it is sound, "fail" when it is not, or "inconclusive" when nothing is being checked.`;

export const judgeStatistics = (ai, text) => ask(ai, RULES, text, ({ answer, verdict }) => {
  const said = clean(answer, 1200);
  return said.length > 30 ? { ...plain({ verdict: ["pass", "fail"].includes(verdict) ? verdict : "inconclusive", answer: said }), judged_by: MODEL_NAME } : null;
});
