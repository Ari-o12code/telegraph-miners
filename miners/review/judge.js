import { MODEL_NAME, ask, clean } from "../../lib/model.js";

const VERDICTS = ["Secure", "Needs changes", "Insecure"];
const RULES = `You review code, configuration, a design or a security question, and say how safe it is.
- Report only weaknesses that the text itself shows and that an attacker could use. Trace where input comes from and whether it is checked, escaped or bound before it is used.
- Code that looks risky but is handled correctly is not a weakness: parameterised queries, escaped output, constant values, test-only code.
- "Insecure": at least one weakness that can be exploited with serious effect. "Needs changes": real but limited weaknesses, or missing hardening that matters here. "Secure": no real weakness in what was given.
- Count distinct weaknesses once each. Never invent advisories, versions or file names.
Fields: "verdict": "Secure", "Needs changes" or "Insecure". "issues": the CWE id of each distinct weakness, such as "CWE-89", or []. "vulnerability_count": how many. "reason": one to three plain sentences naming the deciding weakness and the fix, or why it is safe.`;

export function judgeSecurity(ai, text, { kind = "code", about = "", known = "" } = {}) {
  return ask(ai, RULES, `${about}${known ? `\n[Pattern checks matched: ${known}]\n` : ""}\n${text}`.trim(), ({ verdict, issues, vulnerability_count, reason }) => {
    const said = clean(reason, 700);
    if (!VERDICTS.includes(verdict) || !said) return null;
    const ids = [...new Set((Array.isArray(issues) ? issues : []).map((id) => String(id).match(/CWE-\d{1,4}/i)?.[0].toUpperCase()).filter(Boolean))].slice(0, 20);
    const count = verdict === "Secure" ? 0 : Math.max(ids.length, Math.min(50, Number.isInteger(vulnerability_count) ? vulnerability_count : 1), 1);
    const summary = `${said} Judged by a language model (${MODEL_NAME}) from the text alone. A clean result is not proof of safety.`;
    return { kind, verdict, vulnerability_count: count, issues: verdict === "Secure" ? [] : ids, summary, source: `${MODEL_NAME} on Workers AI`, answer: `${verdict}. ${count} ${count === 1 ? "weakness" : "weaknesses"} found. ${summary}` };
  });
}
