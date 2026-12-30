import { badInput } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, askAbout, explained, phrases, tidy } from "../../lib/model.js";

const RULES = `You resolve one customer support ticket, as the best agent on the team would.
- Find what the customer needs, the most likely cause, and the fix. Use policies, order facts and product details only when the ticket gives them. Never invent a policy, a refund, a date, a link, an email address or a phone number: where one is needed, say who must check it.
- When the ticket has several problems, deal with each one, the most urgent first.
- "resolved": true when the steps settle the matter for the customer or tell the agent exactly how to. False when it needs a person with access, a refund approval, an engineer, or facts that the ticket lacks.
- "resolution": two to four plain sentences: the cause, the fix, and what happens next.
- "steps": 2 to 6 short instructions in order.
- "escalate": who to pass it to, in a few words, or null.
- "category": one or two words. "priority": "low", "normal", "high" or "urgent". Safety, fraud, data loss, legal threats and outages for many people are urgent.
- "brief": the resolution in at most 80 characters.`;

// First steps by kind of ticket, for when the model is out.
const PLAYBOOK = [
  ["security", "urgent", /\b(?:hacked|fraud|unauthori[sz]ed|phishing|breach|stolen|suspicious (?:login|charge))/i, "Secure the account first, then trace what was done.", ["Reset the password and sign out every device", "Turn on two-factor sign-in", "List the activity the customer doesn't recognise and reverse it", "Tell the security team"], "the security team"],
  ["billing", "high", /\b(?:charged|billing|invoice|refund|payment|double charge|overcharge|subscription)/i, "Compare the charge with the plan and the payment record, and refund what was taken in error.", ["Find the charge in the payment record", "Compare it with the plan or the order", "Refund a duplicate or wrong charge", "Write to the customer with the amount and the date to expect it"], "billing"],
  ["sign-in", "normal", /\b(?:password|log ?in|sign ?in|locked out|2fa|verification code|reset (?:link|email))/i, "Restore access with a password reset, after checking the address on the account.", ["Confirm the email address on the account", "Send a new reset link and check the spam folder", "Clear the browser's cookies or try a private window", "Unlock the account if too many tries locked it"], null],
  ["delivery", "high", /\b(?:package|parcel|deliver|shipping|shipment|tracking|order (?:has not|hasn't|never) arrived|damaged)/i, "Trace the parcel with the carrier, then replace it or refund it.", ["Check the tracking and the delivery address", "Open a trace with the carrier", "Send a replacement or a refund if it is lost or damaged", "Give the customer a date for the next update"], null],
  ["fault", "high", /\b(?:error|crash|bug|not working|broken|fails?|down|slow|freez)/i, "Reproduce the fault, apply the known fix, and pass it to engineering if it stays.", ["Note the device, version and exact error message", "Update or reinstall, then restart", "Try to reproduce the fault", "Send the logs to engineering if it stays"], "engineering"],
];

export function byRules(ticket) {
  const [category, priority, , resolution, steps, escalate] = PLAYBOOK.find(([, , pattern]) => pattern.test(ticket)) ?? ["general", "normal", null, "Confirm what the customer needs, answer it from the help pages, and follow up.", ["Restate the problem and confirm it with the customer", "Answer from the help pages", "Follow up within one working day"], null];
  return { resolved: !escalate, resolution, steps, escalate, category, priority, brief: resolution.slice(0, 80), judgedBy: "rules" };
}

export async function resolveTicket({ ticket, question = "" }, ai) {
  const text = question && question !== ticket ? `${ticket}\n\nThe whole request: ${question}` : ticket;
  if (text.replace(/[^\p{L}]/gu, "").length < 8) throw badInput("Send the text of the support ticket.");
  const found = await askAbout(ai, RULES, text, ({ resolved, resolution, steps, escalate, category, priority, brief }) => {
    // An address that the ticket doesn't give is made up.
    const own = (line) => line.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, (found) => (text.includes(found) ? found : "the support address"));
    const said = own(tidy(resolution, 900));
    const list = phrases(steps, 6, 200).map(own);
    if (typeof resolved !== "boolean" || !said || !list.length) return null;
    return { resolved, resolution: said, steps: list, escalate: tidy(escalate, 80) || null, category: tidy(category, 40).toLowerCase() || "general", priority: ["low", "normal", "high", "urgent"].includes(priority) ? priority : "normal", brief: tidy(brief, 80) || said.slice(0, 80), judgedBy: SMALL_NAME };
  }, { model: MODEL_SMALL }).catch(() => byRules(text));
  if (found.general) return explained(found);
  const { judgedBy, reply, ...rest } = found;
  return {
    ...rest, sources: ["the ticket's own text"], judged_by: judgedBy,
    answer: `${reply ? `${reply} ` : ""}${rest.resolved ? "Resolved" : "Not resolved yet"}. ${rest.resolution} Steps: ${rest.steps.map((step, i) => `${i + 1}. ${step}`).join(". ")}.${rest.escalate ? ` Pass it to ${rest.escalate}.` : ""}`,
  };
}
