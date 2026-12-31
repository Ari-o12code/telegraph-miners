import { badInput } from "../../lib/errors.js";
import { clean } from "../../lib/model.js";
import { pagesOn } from "../../lib/results.js";
import { combined, listed, round, signsIn, upper } from "../../lib/signs.js";
import { CALMS, PRESSURE, SCHEMES } from "./schemes.js";

const CASE = /\b(?:fraud\w*|ponzi|pyramid scheme|embezzl\w+|convicted|scam\w*|swindl\w+|launder\w+|insider trading|indicted|pleaded guilty|sentenced|defraud\w*|misappropriat\w+|briber\w+|falsif\w+|accounting (?:scandal|irregularit\w+)|con (?:man|artist))\b/i;
const ABOUT = /\b(?:what (?:is|are|does)|define|explain|meaning of|how (?:do|does|can|is|are|to)|signs? of|red flags?|difference between|examples? of|prevent|protect|avoid)\b/i;
const out = (verdict, score, type, signals, answer, sources) => ({ verdict, fraud_type: type, risk_score: round(score), confidence: round(Math.max(0.5, Math.min(0.97, Math.abs(score - 0.5) + 0.5))), signals, answer, ...(sources ? { sources } : {}) });

// A company or person on record for fraud.
async function onRecord(name, question) {
  const [page] = (await pagesOn(name, 2).catch(() => [])).filter(({ title }) => clean(name, 80).toLowerCase().split(/\W+/).filter((word) => word.length > 3).some((word) => title.toLowerCase().includes(word)));
  if (!page) return null;
  const lines = page.text.split(/(?<=[a-z\d)"][.!?])\s+(?=[A-Z])/);
  const told = lines.filter((line) => CASE.test(line)).slice(0, 2);
  if (!told.length) return out("no record found", 0.1, null, [], `I found no sign of fraud in the public summary of ${page.title}. ${lines[0]} That is not proof that it is honest, so send the message, offer or payment in question for a check of its own.`, ["Wikipedia"]);
  const yes = /^\W*(?:is|was|did|has|were)\b/i.test(question) ? "Yes. " : "";
  return out("documented fraud case", 0.95, "documented case", told.map((line) => clean(line, 160)), `${yes}${page.title} is a documented fraud case. ${told[0] === lines[0] ? "" : `${lines[0]} `}${told.join(" ")}`, ["Wikipedia"]);
}

export async function detectFraud(params) {
  const { answer, ...rest } = await judge(params);
  const [first, second = ""] = answer.split(/(?<=[a-z\d)"][.!?])\s+(?=[A-Z])/);
  return { subject: clean(params.subject, 200), ...rest, summary: clean(`${first} ${second}`, 400), answer };
}

async function judge({ subject, question = "" }) {
  const text = clean([question && !subject.includes(question) ? question : "", subject].filter(Boolean).join("\n"), 6000);
  if (!/\p{L}{3}/u.test(text)) throw badInput("Send the message, offer or payment to check for fraud.");
  // The words of the request are not signs in the message.
  const said = subject.replace(/\b(?:is|are|was|could|does|do)\b[^.?!]{0,70}\b(?:scam|fraud\w*|legit\w*|suspicious|genuine|safe|trust\w*)\b[^.?!]{0,30}\?/gi, " ");
  const found = SCHEMES.map((scheme) => { const signs = signsIn(said, scheme.signs); return { scheme, signs, score: combined(signs) }; }).filter(({ signs }) => signs.length).sort((a, b) => b.score - a.score);
  const [best] = found;
  const named = SCHEMES.filter(({ other, name }) => other.test(text) || text.toLowerCase().includes(name));
  if (named.length && ABOUT.test(text) && (!best || best.score < 0.75 || text.length < 160)) {
    const [one, two] = named;
    const term = clean(text.match(one.other)?.[0] ?? "", 40).toLowerCase();
    const line = (scheme) => `${scheme === one && term && !scheme.name.includes(term) ? `${upper(term)} is a form of ${scheme.name}.` : `${upper(scheme.name)}:`} ${scheme.how} The signs: ${listed(scheme.signs.map(([, , note]) => note))}. To stop it, ${scheme.stop}.`;
    return out("explanation", 0.5, one.name, one.signs.map(([, , note]) => note), `${line(one)}${two ? ` ${line(two)}` : ""}`);
  }
  if (!best && subject.trim().split(/\s+/).length <= 7) { const record = await onRecord(subject.replace(/\?/g, ""), question || subject); if (record) return record; }
  const pressure = signsIn(said, PRESSURE);
  const calms = signsIn(said, CALMS);
  const score = Math.min(0.98, combined([...(best?.signs ?? []), ...(found[1]?.signs ?? []).map((sign) => ({ ...sign, weight: sign.weight / 2 })), ...(best ? pressure : pressure.map((sign) => ({ ...sign, weight: sign.weight / 2 })))], best && best.score > 0.8 ? [] : calms) || 0.04);
  const signs = [...(best?.signs ?? []), ...pressure, ...(found[1]?.signs ?? []).slice(0, 1)];
  const quoted = signs.slice(0, 5).map(({ note, quote }) => `${note} ("${quote}")`);
  const asks = /^\W*(?:is|are|was|could|does|do|should|can)\b|\?/i.test(question || subject);
  const likely = score >= 0.6;
  const type = best?.scheme.name ?? null;
  if (likely) return out("likely fraud", score, type, signs.map(({ note }) => note), `${asks && !/\b(?:safe|legit\w*|genuine|trust\w*|real|ok(?:ay)?)\b/i.test(question || subject) ? "Yes, this" : "This"} looks like fraud, most likely ${type}. The signs: ${quoted.join("; ")}. ${best.scheme.how} Advice: ${best.scheme.stop}.`);
  if (score >= 0.3) return out("suspicious", score, type, signs.map(({ note }) => note), `This is suspicious but not proven to be fraud. ${quoted.length ? `What stands out: ${quoted.join("; ")}.` : ""}${type ? ` It would fit ${type}.` : ""} Check with the other side through a number or site found separately, and pay nothing until then.`);
  return out("no clear sign of fraud", score, null, [], `I see no clear sign of fraud in this. ${calms.length ? `In its favour, ${listed(calms.map(({ note }) => note))}. ` : ""}It asks for no secret code, fee or hurried payment. If it goes on to ask for money or a password, treat it as suspect.`);
}
