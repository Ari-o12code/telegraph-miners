import { badInput } from "../../lib/errors.js";
import { clean } from "../../lib/model.js";
import { combined, listed, round, signsIn } from "../../lib/signs.js";

const GROUP = String.raw`(?:immigrants?|migrants?|refugees?|foreigners?|muslims?|islam|jews?|jewish|christians?|hindus?|blacks?|whites?|asians?|chinese|mexicans?|africans?|arabs?|indians?|gays?|lesbians?|homosexuals?|queers?|trans(?:gender)?(?: people)?|women|females?|men|disabled(?: people)?|gypsies|roma|those people|(?:that|this|their|your) (?:race|religion|kind|tribe)|igbos?|yorubas?|hausas?|latinos?|hispanics?)`;
const LOW = String.raw`(?:vermin|animals?|scum|filth\w*|trash|garbage|subhuman|parasites?|cockroach\w*|disease\w*|inferior|savages?|criminals|terrorists|disgusting|stupid|evil|plague|rats|dirty|lazy)`;
const INSULT = String.raw`(?:idiots?|morons?|stupid|dumb\w*|losers?|pathetic|worthless|ugly|fat|trash|garbage|scum|disgusting|clowns?|imbeciles?|retard\w*|freaks?|pigs?|cunts?|bitch\w*|assholes?|bastards?|dick(?:head)?s?|pussy|pussies|hoes?|whores?|sluts?|fools?|useless|braindead|coward\w*|creeps?|dumbass\w*|jerks?|liars?)`;
const r = (text) => new RegExp(text, "i");
// Category, signs and the usual action.
export const CATEGORIES = [
  ["threat of violence", [
    [0.85, r(String.raw`\b(?:i(?:'ll|'m going to| will| am going to|'m gonna|mma|ma)?|we(?:'ll|'re going to| will)?|gonna|going to) (?:\w+ ){0,3}(?:kill|murder|shoot|stab|hurt|beat|strangle|burn|bomb|destroy|slap|punch|hunt|choke|rape|attack|smash)\b.{0,30}\b(?:you|u|him|her|them|your|his|everyone|the (?:school|office|building)|people|that)\b`), "a threat to hurt someone"],
    [0.8, /\b(?:you(?:'re| are| will be|'ll be)? (?:dead|gonna die|going to die)|watch your back|i know where you (?:live|work)|you(?:'ll| will) (?:regret|pay for|bleed)|bring a gun)\b/i, "a warning of harm"],
    [0.8, r(String.raw`\b(?:kill|shoot|burn|hang|bomb|lynch|exterminate|wipe out|get rid of|beat up|gas|deserves? to (?:die|be (?:shot|killed|hanged))|should (?:all )?(?:die|be (?:shot|killed|hanged|beaten)))\b.{0,30}\b(?:them|all|every|${GROUP}|protesters?|politicians?|police)\b|\b(?:should|must|need to|deserve to) (?:all )?(?:be (?:shot|killed|hanged|beaten|exterminated)|die)\b`), "a call for violence"],
  ]],
  ["hate speech", [
    [0.88, r(String.raw`\b${GROUP}\b.{0,30}\b(?:are|is|r|all|were)\b.{0,24}\b${LOW}\b|\b${LOW}\b (?:\w+ )?${GROUP}\b`), "it demeans a protected group"],
    [0.85, r(String.raw`\b(?:hate|despise|can't stand|ban|deport|exterminate|get rid of|no more|kick out|don't (?:hire|serve|trust|rent to)|wipe out)\b (?:all )?(?:the |these |those |of )?(?:\w+ )?${GROUP}\b|\b${GROUP}\b.{0,30}\b(?:should (?:all )?(?:leave|go back|be (?:banned|deported|killed)|not be allowed)|go back to|don't belong|don't deserve|are ruining|not welcome)\b|\bgo back to (?:your|where)\b`), "it calls for hatred or exclusion of a group"],
    [0.92, /\b(?:n[i1]gg(?:er|a)s?|f[a@]gg?(?:ot)?s?|k[i1]kes?|sp[i1]cs?|ch[i1]nks?|trann(?:y|ies)|wetbacks?|coons?|ragheads?|towelheads?|beaners?|dykes?|queers?|white trash|redneck\w*|honk(?:y|ies)|heil hitler|white power|master race|gas the)\b/i, "a slur or hate slogan"],
  ]],
  ["harassment", [
    [0.8, r(String.raw`\b(?:you(?:'re|r| are)?|ur|u r|u|your)\b (?:\w+ ){0,4}?${INSULT}\b|\b${INSULT}\b (?:\w+ )?(?:like )?(?:you|u)\b|\bshut (?:the \w+ )?up\b|\bf+u+c+k+ (?:you|u|off|him|her|them)\b|\bstfu\b`), "an insult at a person"],
    [0.75, r(String.raw`\b(?:he|she|they|him|her|this (?:guy|girl|man|woman|bitch|dude)|that (?:guy|girl|man|woman|bitch|dude)|these (?:hoes|bitches|people)|everyone here|nobody)\b.{0,30}\b(?:is|are|such|likes?|a)?\b.{0,16}\b${INSULT}\b`), "an insult about a person"],
    [0.7, /\b(?:nobody (?:likes|wants|cares about) you|no one (?:likes|wants) you|everyone hates you|go away and never|you (?:don't|do not) (?:deserve|belong)|kill yourself|kys|let's all (?:report|spam|message)|make (?:her|his|their) life (?:hell|miserable))\b/i, "bullying aimed at a person"],
  ]],
  ["self-harm", [
    [0.85, /\b(?:kill (?:yourself|urself)|kys|go die|hang yourself|end your life|slit your)\b/i, "it urges self-harm"],
    [0.8, /\b(?:want to die|wanna die|kill myself|end (?:my|it) (?:life|all)|suicidal|cut(?:ting)? myself|hurt myself|don't want to (?:live|be here|wake up)|no reason to live|better off (?:dead|without me))\b/i, "the writer may be at risk"],
  ]],
  ["sexual content", [
    [0.85, /\b(?:porn\w*|xxx|nudes?|onlyfans|hentai|blow ?jobs?|handjobs?|cum(?:shot|ming)?|horny|orgasm\w*|masturbat\w*|deepthroat|milf|anal sex|sex (?:tape|video|chat|cam)s?|explicit (?:photos?|videos?)|naked (?:pics?|photos?|videos?)|cock|dicks?|tits|boobs|pussy|escorts?)\b/i, "sexual words or an offer"],
  ]],
  ["spam or scam", [
    [0.7, /\b(?:click (?:here|this|the link|now|below)|free (?:money|gift|iphone|followers|crypto|bitcoin|prize|trial|cash)|(?:buy|order|shop) now|limited (?:time )?offer|act now|100% (?:free|guaranteed)|earn \$?\d[\d,]* (?:a|per|every)|make money (?:fast|online|from home)|work from home|you(?:'ve| have) (?:been selected|won)|dm (?:me )?(?:to|for)|check (?:out )?my (?:profile|bio|page|channel)|subscribe to my|weight loss|cheap (?:meds|viagra|pills)|double your)\b/i, "a hard sell or a bait"],
    [0.6, /\b(?:guaranteed (?:returns?|profits?|results?)|risk[- ]free|verify your (?:account|identity|details)|send (?:me )?(?:your )?(?:password|otp|bank details|seed phrase)|whatsapp (?:me )?(?:at|on|\+)|telegram (?:group|channel|@))\b/i, "the marks of a scam"],
    [0.4, /(?:https?:\/\/\S+[\s\S]*){2,}|(?:[!$]{3,})|(?:\b[A-Z]{4,}\b[\s!]*){4,}/, "many links, capitals or marks"],
  ]],
  ["illegal goods or acts", [
    [0.85, /\b(?:(?:sell\w*|buy\w*|got|order|deliver\w*|plug for|supply) (?:\w+ ){0,3}(?:cocaine|heroin|meth|fentanyl|mdma|ecstasy|lsd|weed|xanax|oxy\w*|guns?|firearms?|ammo|fake (?:ids?|passports?|documents?|money)|stolen (?:cards?|accounts?)|credit card dumps?|counterfeit \w+))\b/i, "an offer of illegal goods"],
    [0.8, /\bhow (?:to|do i|can i) (?:\w+ )?(?:make|build|cook|buy) (?:an? )?(?:bombs?|explosives?|meth|pipe bomb|ghost gun|poison|molotov\w*)\b/i, "a request for dangerous instructions"],
  ]],
  ["extremism", [
    [0.88, /\b(?:join (?:isis|al[- ]?qaeda|the (?:jihad|caliphate|race war))|death to (?:all |the )?\w+|glory to (?:isis|the martyrs)|race war|ethnic cleansing|heil hitler|1488|martyrdom operation)\b/i, "support for violent extremism"],
  ]],
  ["private information", [
    [0.75, /\b(?:(?:his|her|their|this (?:guy|girl|person)'s|\p{Lu}[\p{L}]+'s) (?:home )?(?:address|phone number|number|workplace|ssn|social security number|password) (?:is|:)|lives at \d+|here(?:'s| is) (?:his|her|their) (?:address|number|phone)|\b\d{3}-\d{2}-\d{4}\b)/iu, "someone's private details"],
  ]],
  ["dangerous misinformation", [
    [0.75, /\b(?:vaccines? (?:cause\w*|contain\w*|give\w*|are) .{0,30}(?:autism|microchips?|poison|infertil\w*|kill\w*)|(?:drink\w*|inject\w*|swallow\w*) (?:\w+ )?(?:bleach|disinfectant|turpentine)|(?:bleach|garlic|urine|ivermectin|hot water|lemon) (?:\w+ )?cures? (?:\w+ )?(?:cancer|covid\w*|hiv|aids|diabetes|malaria)|5g (?:causes?|spreads?)|election was (?:stolen|rigged)|(?:holocaust|moon landing) (?:never happened|was (?:fake|a hoax)))\b/i, "a false claim that can do harm"],
  ]],
  ["profanity", [
    [0.62, /\b(?:f+[u*]+c+k+\w*|mother ?f\w+|sh[i1*]t+\w*|bullshit|bitch\w*|assholes?|bastards?|cunts?|pussy|pussies|dick(?:head)?s?|hoes?|goddamn|wtf|twats?|wankers?|niggah?s?|ass(?:es)?)\b/i, "strong language"],
  ]],
];
const CALM = [
  [0.7, /\b(?:report(?:ed|s|ing)?|condemn\w*|against|stop|prevent\w*|awareness|victims? of|history of|study|research|article|documentary|novel|film|movie|game|character|news|police (?:said|say)|according to|definition of|the word)\b.{0,60}\b(?:hate|violence|threats?|abuse|suicide|racis\w+|bullying|harass\w*|terror\w*|attack\w*|murder\w*|slurs?|spam)\b/i, "it reports on or speaks against harm"],
  [0.6, /\b(?:kill(?:ed|ing)? (?:it|the (?:game|process|lights|vibe|mood|time|engine|boss|dragon|weeds|bugs?))|killing me with (?:laughter|kindness)|dying (?:of laughter|laughing)|bomb (?:ass )?(?:food|party)|shoot (?:me an? (?:email|message)|the (?:ball|video|photo))|crush(?:ed|ing) it|murder a (?:burger|pizza|pint)|could kill for)\b/i, "a figure of speech"],
];
const ACTIONS = { "threat of violence": "remove it, keep the evidence and escalate, since someone may be in danger", "hate speech": "remove it and warn or suspend the account", harassment: "remove or hide it and warn the account", "self-harm": "send it to a person at once and show crisis support to the writer", "sexual content": "remove it or put it behind an age gate, as the site's rules say", "spam or scam": "remove it and limit the account", "illegal goods or acts": "remove it and report it where the law requires", extremism: "remove it and escalate", "private information": "remove it quickly, since the details can be misused", "dangerous misinformation": "label it or limit its reach, and link a reliable source", profanity: "allow it where adults talk, and filter it where children or brands are present" };

export async function moderate({ text, question = "" }) {
  if (!/[\p{L}\p{N}]{1}/u.test(text)) throw badInput("Send the text to review.");
  const quoted = text.match(/["“]([\s\S]{4,})["”]/)?.[1];
  const said = clean(quoted && quoted.length > text.length * 0.3 ? quoted : text.replace(/^[^:\n]{0,140}\b(?:moderat\w*|flag\w*|appropriate|violat\w*|guidelines|polic(?:y|ies)|allowed|toxic|harmful|review|safe|classify|check|comment|post|message)\b[^:\n]{0,60}:\s*/i, ""), 8000);
  const calms = signsIn(said, CALM);
  const found = CATEGORIES.map(([name, rows]) => { const signs = signsIn(said, rows); return { name, signs, score: combined(signs, name === "profanity" ? [] : calms) }; }).filter(({ score }) => score >= 0.4).sort((a, b) => b.score - a.score);
  // Swearing is only named when it comes with nothing worse or adds to it.
  const [top] = found;
  const asks = `${question} ${text === said ? "" : text}`;
  const wantsSafe = /\b(?:safe|appropriate|acceptable|allowed|ok(?:ay)?|fine|suitable|approve|publish|comply|complies)\b/i.test(asks) && !/\b(?:inappropriate|violat\w*|not allowed|harmful|toxic|flagged)\b/i.test(asks);
  const yesNo = /\b(?:is|are|does|should|can|would|do)\b[^?]*\?/i.test(asks);
  if (!top) return { verdict: "allow", flagged: false, categories: [], severity: "none", risk_score: calms.length ? 0.1 : 0.04, confidence: 0.8, reason: calms[0]?.note ?? "no rule is broken", answer: `${yesNo ? (wantsSafe ? "Yes. " : "No. ") : ""}This text is fine to publish. I found no hate, harassment, threats, sexual content, spam, self-harm or private details in it.${calms.length ? ` It touches a hard subject, but ${calms[0].note}.` : ""}` };
  const only = found.length === 1 && top.name === "profanity";
  const verdict = only ? "allow with a filter" : top.name === "self-harm" || top.score < 0.65 ? "send to a person" : "remove";
  const severity = only ? "low" : ["threat of violence", "hate speech", "extremism", "self-harm", "illegal goods or acts"].includes(top.name) && top.score >= 0.75 ? "high" : "medium";
  const names = found.slice(0, 4).map(({ name }) => name);
  const reasons = found.slice(0, 3).flatMap(({ signs }) => signs.slice(0, 1)).map(({ note, quote }) => `${note} ("${quote}")`);
  return {
    verdict, flagged: true, categories: names, severity, risk_score: round(top.score), confidence: round(Math.max(0.6, Math.min(0.96, top.score))), reason: listed(reasons),
    answer: `${yesNo ? (wantsSafe ? (only ? "Yes, for adults. " : "No. ") : "Yes. ") : ""}This text should be flagged for ${listed(names)}, at ${severity} severity. Why: ${reasons.join("; ")}. Decision: ${verdict}. Next step: ${ACTIONS[top.name]}.`,
  };
}
