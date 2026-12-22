// CVSS v3 base score from its vector, following the FIRST.org formula.
const WEIGHTS = {
  AV: { N: 0.85, A: 0.62, L: 0.55, P: 0.2 },
  AC: { L: 0.77, H: 0.44 },
  UI: { N: 0.85, R: 0.62 },
  C: { H: 0.56, L: 0.22, N: 0 },
};
const PRIVILEGES = { U: { N: 0.85, L: 0.62, H: 0.27 }, C: { N: 0.85, L: 0.68, H: 0.5 } };

function roundUp(value) {
  const whole = Math.round(value * 100_000);
  return whole % 10_000 === 0 ? whole / 100_000 : (Math.floor(whole / 10_000) + 1) / 10;
}

export function baseScore(vector) {
  if (!/^CVSS:3\.[01]\//.test(vector ?? "")) return null;
  const m = Object.fromEntries(vector.split("/").slice(1).map((part) => part.split(":")));
  const impactOf = (key) => WEIGHTS.C[m[key]];
  const parts = [WEIGHTS.AV[m.AV], WEIGHTS.AC[m.AC], PRIVILEGES[m.S]?.[m.PR], WEIGHTS.UI[m.UI], impactOf("C"), impactOf("I"), impactOf("A")];
  if (parts.some((part) => part === undefined)) return null;
  const [av, ac, pr, ui, c, i, a] = parts;
  const sub = 1 - (1 - c) * (1 - i) * (1 - a);
  const changed = m.S === "C";
  const impact = changed ? 7.52 * (sub - 0.029) - 3.25 * (sub - 0.02) ** 15 : 6.42 * sub;
  if (impact <= 0) return 0;
  const total = impact + 8.22 * av * ac * pr * ui;
  return roundUp(Math.min(changed ? 1.08 * total : total, 10));
}
