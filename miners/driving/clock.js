const CLOCK = "(?:(\\d{1,2})(?::|\\.)(\\d{2})\\s*([ap])\\.?m\\.?|(\\d{1,2})\\s*([ap])\\.?m\\.?|([01]?\\d|2[0-3]):([0-5]\\d)|(noon|midday|midnight))";
const DAY = 1440;

// A clock time as minutes after midnight, and whether it was written with 24 hours.
function minutes([, h1, m1, half1, h2, half2, h3, m3, word]) {
  if (word) return { at: /midnight/i.test(word) ? 0 : 720, long: false };
  if (h3 !== undefined) return { at: Number(h3) * 60 + Number(m3), long: true };
  const hour = Number(h1 ?? h2);
  if (hour > 12) return null;
  return { at: ((hour % 12) + (/p/i.test(half1 ?? half2) ? 12 : 0)) * 60 + Number(m1 ?? 0), long: false };
}
const near = (text, words) => { const match = text.match(new RegExp(`${words}\\s*${CLOCK}`, "i")); return match ? minutes(match) : null; };

export function times(text) {
  const leave = near(text, "\\b(?:leav\\w*|left|depart\\w*|set(?:ting)? (?:off|out)|start\\w*|go|going|head\\w*|pick(?:ed)? up|it(?:'s| is)(?: now)?|now|current time(?: is)?|at)\\b(?:(?!\\b(?:by|before|arriv\\w*|until|reach\\w*)\\b)[^.?!]){0,45}?");
  const arrive = near(text, "\\b(?:by|before|arriv\\w*(?: there)?(?: at| by)?|be (?:there|in [\\w ]{2,20}) (?:at|by|for)|get there (?:at|by|for)|no later than|reach\\w*[^.?!]{0,25} (?:at|by)|starts? at|flight (?:is )?(?:at|leaves at)|meeting (?:is )?at|check-?in (?:is )?at)\\b\\s*");
  // "A 7 pm dinner" is a time to be there by.
  const event = arrive ? null : text.match(new RegExp(`${CLOCK}\\s+(?:dinner|lunch|meeting|flight|appointment|show|start|check-?in|wedding|train|kick-?off|class|interview|deadline|ferry|concert|game|match)\\b`, "i"));
  if (event) return { leave: leave && leave.at !== minutes(event)?.at ? leave : null, arrive: minutes(event) };
  return { leave: arrive && leave && arrive.at === leave.at ? null : leave, arrive };
}
export function sayTime(exact, long) {
  const at = Math.round(exact);
  const day = Math.floor(at / DAY);
  const left = ((at % DAY) + DAY) % DAY;
  const [hour, minute] = [Math.floor(left / 60), String(left % 60).padStart(2, "0")];
  const clock = long ? `${String(hour).padStart(2, "0")}:${minute}` : `${hour % 12 || 12}:${minute} ${hour < 12 ? "AM" : "PM"}`;
  return `${clock}${day === 1 ? " the next day" : day === -1 ? " the day before" : day > 1 ? ` ${day} days later` : day < -1 ? ` ${-day} days before` : ""}`;
}
export function sayTrip(seconds) {
  const total = seconds < 600 ? Math.max(1, Math.round(seconds / 60)) : Math.round(seconds / 300) * 5;
  const [hours, rest] = [Math.floor(total / 60), total % 60];
  return [hours ? `${hours} hour${hours === 1 ? "" : "s"}` : "", rest || !hours ? `${rest} minute${rest === 1 ? "" : "s"}` : ""].filter(Boolean).join(" ");
}
