import { badInput } from "../../lib/errors.js";
import { MODEL_NAME, askAbout, explained, tidy } from "../../lib/model.js";
import { looksLikeCode, reviewCode } from "../review/code.js";
import { reviewWords } from "../review/words.js";
import { codeAdvice } from "./advice.js";
import { linked, readLink } from "./source.js";

const RULES = `You review code as a senior engineer would before it is merged.
Trace what it does on ordinary input and on edge cases: empty, zero, negative, null, very large, repeated and concurrent input. Look for wrong results, crashes, off-by-one errors, missing error handling, leaks, races, security holes, slow loops, and names or structure that will mislead the next reader.
- Report only what the code shows, the most serious first. Never invent a line, a caller or a requirement. A style remark is only worth it when nothing worse is there. In a diff, judge the change and not the old code around it.
- "verdict": "approve" when nothing needs to change before merging, "comment" when only small improvements are worth making, "request_changes" when a finding gives a wrong result, a crash, a security hole or a data loss.
- "findings": up to 7 objects, each with "severity" ("critical", "high", "medium" or "low"), "problem" (one sentence with the line, name or input that shows it) and "fix" (one short sentence, with the corrected code when it fits on a line), or [].
- "summary": one or two plain sentences: what the code does, and the deciding point.
Fields: exactly those above.`;

const VERDICTS = { approve: "Approve", comment: "Approve with comments", request_changes: "Request changes" };
const RANK = ["low", "medium", "high", "critical"];

export async function review({ code, question = "" }, ai) {
  const whole = question && question !== code && !question.includes(code) ? `${code}\n\n[The whole request: ${question}]` : code;
  const read = linked(whole) ? await readLink(whole) : null;
  if (!read && whole.replace(/\s/g, "").length < 12) throw badInput("Send the code to review, or a public GitHub link to the change.");
  const text = read ? `${whole.slice(0, 1500)}\n\n[What ${read.link} holds${read.cut ? ", its first part" : ""}]\n${read.code}` : whole;
  const note = read?.cut ? " Only the first part of the change was read." : "";
  try {
    const found = await askAbout(ai, RULES, text, ({ verdict, findings, summary }) => {
      const said = tidy(summary, 700);
      if (!said || !Object.hasOwn(VERDICTS, verdict) || !Array.isArray(findings)) return null;
      const list = findings.filter((one) => one?.problem && RANK.includes(one.severity)).map(({ severity, problem, fix }) => ({ severity, problem: tidy(problem, 320).replace(/\.$/, ""), fix: tidy(fix, 260).replace(/\.$/, "") })).sort((a, b) => RANK.indexOf(b.severity) - RANK.indexOf(a.severity)).slice(0, 7);
      return { verdict: verdict === "approve" && list.some(({ severity }) => RANK.indexOf(severity) > 1) ? "request_changes" : verdict, list, said };
    }, { maxTokens: 2800 });
    if (found.general) return explained(found);
    const lines = found.list.map(({ severity, problem, fix }) => `${severity}: ${problem}${fix ? `. Fix: ${fix}` : ""}`);
    return { verdict: found.verdict, findings: lines, finding_count: lines.length, summary: found.said, judged_by: MODEL_NAME, answer: `${found.reply ? `${found.reply} ` : ""}${VERDICTS[found.verdict]}. ${found.said}${lines.length ? ` Findings: ${lines.map((line, i) => `${i + 1}. ${line}`).join(". ")}.` : " No findings."}${note}` };
  } catch (error) {
    const source = read?.code ?? code;
    if (!looksLikeCode(source)) {
      const words = reviewWords(whole);
      if (words) return { verdict: words.verdict === "Insecure" ? "request_changes" : "comment", findings: words.issues, finding_count: words.vulnerability_count, summary: words.summary, judged_by: "pattern checks", answer: `${words.verdict === "Insecure" ? "Request changes" : "Approve with comments"}. ${words.summary}` };
      const known = codeAdvice(whole);
      if (!known) throw error;
      return { verdict: "comment", findings: [], finding_count: 0, summary: known, judged_by: "review guide", answer: known };
    }
    const { issues, summary, vulnerability_count: count } = reviewCode(source);
    return { verdict: count ? "request_changes" : "comment", findings: issues, finding_count: count, summary, judged_by: "pattern checks", answer: `${count ? "Request changes" : "No verdict yet"}. This was checked by patterns only. ${summary}${note}` };
  }
}
