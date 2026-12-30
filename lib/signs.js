import { clean } from "./model.js";

// "No password" and "never asked for a fee" are not signs.
const DENIED = /\b(?:no|not|without|isn't|wasn't|aren't|don't|doesn't|didn't|never|nor|free of|zero|0)\b[\s\w,/'-]{0,22}$/i;

// Each row is a weight from 0 to 1, a pattern and the words to report. The words that matched come back too.
export function signsIn(text, rows) {
  return rows.flatMap(([weight, pattern, note]) => {
    for (const match of text.matchAll(new RegExp(pattern.source, `${pattern.flags.replace("g", "")}g`))) if (!DENIED.test(text.slice(Math.max(0, match.index - 34), match.index))) return [{ weight, note, quote: clean(match[0], 90), at: match.index }];
    return [];
  });
}

// Signs add up without passing 1, and good signs take a share off.
export const combined = (signs, calms = []) => (1 - signs.reduce((left, { weight }) => left * (1 - weight), 1)) * calms.reduce((left, { weight }) => left * (1 - weight), 1);
export const round = (value) => Math.round(value * 100) / 100;
export const listed = (parts) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);
export const upper = (text) => text.charAt(0).toUpperCase() + text.slice(1);
