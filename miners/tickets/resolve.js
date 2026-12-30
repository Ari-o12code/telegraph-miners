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

// What the ticket says is wrong, in its own words, and the order or invoice it names.
const issueOf = (ticket) => {
  const line = tidy(ticket.split(/\n\nThe whole request:/)[0].replace(/^(?:hi|hello|dear|hey)\b[^,.!\n]{0,30}[,.!\n]\s*/i, ""), 220).replace(/["“”]/g, "'");
  return line.length > 12 ? `The customer writes: "${line.replace(/[.!?]+$/, "")}". ` : "";
};

// First steps by kind of ticket, for when the model is out.
const PLAYBOOK = [
  ["safety", "urgent", /\b(?:smok(?:e|es|ing)|burn(?:s|t|ing)?|fire|sparks?|electric shock|injur\w*|hurt|gas leak|allergic|poison\w*)\b/i, "Treat it as a safety report: the customer must stop using the product now, and it is replaced or refunded once it is safe.", ["Tell the customer to switch it off, unplug it and stop using it", "Ask whether anyone was hurt and for photos and the serial number", "Report it to the product safety team and check for a recall", "Arrange a return, then a replacement or refund"], "the product safety team"],
  ["security", "urgent", /\b(?:hacked|fraud|unauthori[sz]ed|phishing|breach|stolen|suspicious (?:login|charge)|(?:logged|signed) in(?:to)? (?:to )?my account|changed (?:my|the) (?:email|password|(?:phone )?number|address)\b(?=[^.]*\b(?:account|I didn|not me|wasn))|changed my (?:email|password|number)|didn't (?:make|request|order))\b/i, "Secure the account first, then trace what was done and undo it.", ["Lock the account and sign out every device", "Confirm who the owner is by a second route and restore the email address", "Reset the password and turn on two-factor sign-in", "List the activity the customer doesn't recognise and reverse it"], "the security team"],
  ["complaint", "urgent", /\b(?:lawyer|solicitor|legal action|sue|small claims|ombudsman|(?:third|fourth|fifth) time (?:I|we) (?:ask|write|contact)|still no (?:reply|answer|response))\b/i, "It has waited too long and may turn into a legal claim, so a named person takes it over and answers today.", ["Apologise for the wait and name the person who now owns it", "Read the earlier messages and find what was promised", "Give a decision or a dated next step today", "Pass any legal threat to the legal team before replying in detail"], "a team lead"],
  ["outage", "urgent", /\b(?:(?:whole |entire )?(?:site|system|service|platform|server|api|app)s? (?:is|are|has been|went) (?:completely )?(?:down|offline|unavailable)|outage|all (?:of )?(?:our|my) (?:\w+ )?(?:staff|users|customers|team))\b/i, "Treat it as an outage: many people can't work, so engineering starts now and the customer gets updates until service is back.", ["Check the status page and monitoring to confirm the outage and its extent", "Open an incident and page the on-call engineer", "Tell the customer that it's confirmed, give any workaround, and set the time of the next update", "Confirm when service is back, then send the cause and what will prevent it"], "the on-call engineer"],
  ["billing", "high", /\bcharged?\b[\s\S]{0,60}\bafter\b[\s\S]{0,40}\bcancel\w*|\bcancel\w*\b[\s\S]{0,60}\b(?:still|again|but)\b[\s\S]{0,40}\b(?:charged?|billed)/i, "The charge came after the cancellation, so confirm the date it was cancelled, refund the charge and make sure renewal is off.", ["Find the cancellation date and the date of the charge", "Refund the charge if it came after the cancellation took effect", "Turn off renewal so that it can't happen again", "Write to the customer with the amount and the date to expect it"], "billing, for the refund"],
  ["address change", "high", /\b(?:change|update|correct|wrong)\b[^.]{0,30}\b(?:delivery|shipping) address\b/i, "The address can still be changed while the order hasn't shipped, so change it now and hold the order until it's done.", ["Check that the order hasn't left the warehouse", "Confirm who the customer is and take the full new address", "Update the order and check that the shipping cost is the same", "Confirm the new address and delivery date in writing. If it has shipped, ask the carrier to redirect it"], null],
  ["wrong or damaged item", "high", /\b(?:arrived|came|received|delivered)\b[^.]{0,40}\b(?:cracked|broken|damaged|wrong|defective|faulty|torn|missing (?:parts?|pieces?))\b|\bwrong (?:item|size|colou?r|product)\b/i, "Send a replacement at no cost, or a refund if the customer prefers one, and have the faulty item returned on a prepaid label.", ["Confirm the order number and ask for a photo of the item", "Check stock and send the replacement, or refund if that is what the customer asked for", "Send a prepaid label for the return", "Give the tracking number and delivery date for the new one"], null],
  ["tracking", "high", /\bwhere(?:'s| is) (?:my|our|the)\b[^.?]*\b(?:order|parcel|package|delivery)\b|\btracking\b[^.]{0,40}\b(?:hasn't|has not|not|stuck|no) (?:\w+ )?(?:moved|updated?|changed|movement|update)?/i, "The parcel has stopped moving, so open a trace with the carrier now, and replace or refund it if it isn't found by a set date.", ["Read the last scan on the tracking and check the delivery address", "Open a trace with the carrier and note its reference", "Tell the customer the last known place and the date of the next update", "Send a replacement or a refund if the trace finds nothing by that date"], null],
  ["feature request", "low", /\b(?:please|could you|would be (?:nice|great)|wish|love to see|feature request|suggest\w*)\b[^.]*\b(?:add|support|include|dark mode|feature|option|integrat\w+)\b/i, "This asks for something the product may not have yet: log it for the product team, and tell the customer honestly that there's no date.", ["Check that the option doesn't exist already, and offer the nearest one", "Log the request with the reason the customer gives", "Thank the customer and say that it's recorded, with no promise of a date", "Tell them if it ships"], null],
  ["cancellation", "normal", /\bcancel\w*\b/i, "Cancel the renewal, and confirm in writing the end date and what happens to the data until then.", ["Confirm the account and the plan", "Turn off renewal from the end of the paid period", "Check how long data is kept after that and keep or export it as asked", "Send a written confirmation with both dates"], null],
  ["delivery", "high", /\b(?:package|parcel|deliver\w*|shipping|shipment|tracking|order (?:has not|hasn't|never) arrived|arrived (?:with|broken|damaged)|damaged|cracked)\b/i, "Check the order, then replace or refund what is lost or damaged.", ["Check the order, its tracking and the delivery address", "Ask for a photo of any damage, or open a trace with the carrier", "Send a replacement or a refund, as the policy allows", "Give the customer a date for the next update"], null],
  ["usage limit", "normal", /\b(?:429|rate limit\w*|too many requests|quota|usage limit)\b/i, "The requests go over the plan's limit, so the server refuses the extra ones. Slow the requests down or move to a plan with a higher limit.", ["Compare the request rate with the plan's limit", "Spread requests out or queue them to stay under it", "Retry after a pause that grows each time, following the Retry-After header", "Cache repeated answers, or upgrade if the higher rate is needed"], null],
  ["how to", "low", /\bhow (?:do|can|to|would)\b[^.?]*\b(?:export|download|import|change|set|add|find|turn|use|connect|share)\b/i, "This is a question about using the product: show the exact place for it, or say plainly if the product can't do it.", ["Check the option in the customer's plan and version", "Send the steps from the menu to the result", "If the option is missing, offer the nearest way, such as another format or an export by support", "Log a feature request if it doesn't exist"], null],
  ["billing", "high", /\b(?:charged|billing|refund\w*|double charge|overcharge\w*|payment|money back)\b/i, "Compare the charge with the plan and the payment record, and refund what was taken in error.", ["Find the charge in the payment record", "Compare it with the plan or the order", "Refund a duplicate or wrong charge", "Write to the customer with the amount and the date to expect it"], "billing"],
  ["invoice details", "normal", /\b(?:invoice|receipt|VAT(?: number)?|company name|billing address)\b/i, "Correct the billing details on the account and issue the invoice again.", ["Confirm the legal name, address and tax number", "Update the billing details on the account", "Cancel and reissue the invoice with the right details", "Send the new copy"], null],
  ["sign-in", "normal", /\b(?:password|log ?in|sign ?in|locked|2fa|verification code|reset (?:link|email))\b/i, "Restore access with a password reset, after checking the address on the account.", ["Confirm the email address on the account", "Send a new reset link and check the spam folder", "Clear the browser's cookies or try a private window", "Unlock the account if too many tries locked it"], null],
  ["connection", "normal", /\b(?:offline|router|wi-?fi|won't connect|not connecting|pair(?:ing)?|bluetooth)\b/i, "The device most likely still has the old network's name and password, so it has to join the network again.", ["Restart the device and the router", "Remove the old network in the app and run set-up again with the new name and password", "Use the 2.4 GHz network if the device doesn't support 5 GHz", "Update the device and move it nearer the router if it drops again"], null],
  ["fault", "high", /\b(?:error|crash\w*|bug|not working|broken|fails?|down|slow|freez\w*)\b/i, "Reproduce the fault, apply the known fix, and pass it to engineering if it stays.", ["Note the device, version and exact error message", "Update or reinstall, then restart", "Try to reproduce the fault", "Send the logs to engineering if it stays"], "engineering"],
];
const GENERAL = ["general", "normal", null, "Confirm what the customer needs, answer it from the help pages, and follow up.", ["Restate the problem and confirm it with the customer", "Answer from the help pages", "Follow up within one working day"], null];
const RANK = ["low", "normal", "high", "urgent"];

export function byRules(ticket) {
  const hits = PLAYBOOK.filter(([, , pattern]) => pattern.test(ticket)).sort((a, b) => RANK.indexOf(b[1]) - RANK.indexOf(a[1]));
  // A second problem counts when the ticket says there is one.
  // The more exact entries come first among equals: they are listed before the broad ones.
  const taken = hits.slice(0, /\b(?:also|as well|and another|second problem)\b/i.test(ticket) ? 3 : 1);
  const [first, ...more] = taken.length ? taken : [GENERAL];
  const [category, priority, , , , escalate] = first;
  const resolution = `${issueOf(ticket)}${[first, ...more].map(([, , , text]) => text).join(" ")}`;
  const steps = more.length ? [first, ...more].flatMap(([, , , , list]) => list.slice(0, 2)) : first[4];
  const asked = /\bpriority\b[^.]*\?/i.test(ticket) ? `This ticket is ${priority} priority.` : "";
  return { resolved: !escalate, resolution, steps, escalate, category, priority, brief: first[3].slice(0, 80).replace(/\s+\S*$/, ""), judgedBy: "rules", reply: asked };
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
