import { badInput } from "../../lib/errors.js";
import { MODEL_SMALL, SMALL_NAME, askAbout, explained, phrases, tidy } from "../../lib/model.js";

const RULES = `You pick the keywords and key phrases of a text.
- Choose the terms that say what the text is about: its main subjects, named people, places, products, methods and technical terms, the most important first. Keep multi-word terms whole ("machine learning", not "machine" and "learning"). Use the text's own words, in lower case unless they are names or acronyms.
- Give the number asked for. If none is asked for, give 5 to 10, fewer for a very short text. No filler words, no near-duplicates, nothing that the text doesn't say.
- When the request holds instructions around the text, take the keywords from the text itself only.
Fields: "keywords": the list. "topic": the subject in at most eight words.`;

const STOP = new Set("a an and are as at be been but by can could did do does for from had has have he her his how i if in into is it its may more most my no not of on or our she should so some such than that the their them then there these they this those to too up us was we were what when which who why will with would you your also about after all any because before between both each extract keywords key phrases following list main text give please most other over only own same very just one two new said says like many much make made".split(" "));

// Everyday verbs, which end a phrase in every form they take.
const VERBS = `accept achieve add advise affect agree aim allow announce appear apply argue arrive ask attack avoid base beat become begin believe belong blame block boost borrow bring build buy call carry cause change choose claim clean close collect come compare complete confirm connect consider contain continue convert cook cool cost cover create cross cut damage deal decide decline decrease deliver demand deny depend describe design determine develop die differ discover discuss divide double draw drive drop eat employ enable encourage end enjoy ensure enter establish estimate examine exceed exist expand expect experience explain explore export extend face fail fall feed feel fight fill find finish fit fly focus fold follow force form gain gather get give go grow happen hear help hire hit hold hope hurt identify ignore improve include increase indicate influence inform insist install introduce invest invite involve join jump keep kill know lack last launch lead learn leave let lie lift limit link listen live look lose lower make manage mark mean measure meet mention mix monitor move need notice obtain occur offer open operate order organize own pass pay perform place plan play point pour prefer prepare present preserve press prevent process produce promise promote propose protect prove provide publish pull push put raise reach read realize receive recognize recommend record recover reduce refer reflect refuse regard reject relate release rely remain remember remove repair repeat replace reply report represent request require rescue resist respond rest result return reveal rise roll run save say schedule score seal see seek seem sell send serve set settle shape share shift show shrink shut sign simmer sink sit sleep slow solve sort speak spend spread stand start state stay stop store strengthen strike struggle study submit succeed suffer suggest supply support surround survive take talk teach tell tend think throw tie tighten touch track trade train transform travel treat try turn undergo understand use vary visit vote wait walk want warn warm wash watch wear weigh win wish wonder work worry write whisk preheat stir bake chop prescribe land diagnose feed recognise realise organise boil drain sprinkle click paste ship detect analyze analyse compute`.split(" ");
const PAST = "arose ate beaten became begun began bent bought broke broken brought built came caught chose chosen dealt drew drawn drove driven fallen fell felt flew flown forgot fought found gave given gone gotten grew grown heard held hidden hit hung kept knew known laid led left lent lost made meant met overcame paid proven ran risen rose said sang sank sat saw seen sent shaken shone shot shown shrank slept sold spent split spoke spoken stood stolen stole struck sunk swam taken taught thought threw thrown told took understood went withdrew won wore worn written wrote".split(" ");
const OTHER = "above across after again against ago all almost along already also although always among another any around available twice steady straight stronger weaker higher lower larger smaller greater according four five six seven eight nine ten okay mr mrs dr away back because before behind below best better between beyond big both can't cannot certain common despite different don't due during each early either else enough especially even ever every everyone everything few fewer first former full further good great half hard high however huge important instead itself just key kind large last late later least less like likely little long look lot low main major many maybe might million billion thousand must near nearly never new next nobody nothing now off often old once one ones only onto open other others otherwise over own part particular past per perhaps possible previous quite rather real really recent recently right same second several short similar simply since small someone something sometimes soon still strong sure themselves therefore though three throughout thus today together tomorrow toward towards two under unless until upon usually various via way well whether while whole whose within without yesterday yet year years month months week weeks day days hour hours minute minutes monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december le la les des du de un une et est dans pour sur avec par plus ont sont leurs leur ces cette que qui el los las del y en con para una por se su sus der die das und ist mit von auf ein eine im den dem zu für".split(" ");
const BREAK = new Set([...OTHER, ...PAST, ...VERBS.flatMap((verb) => {
  const root = verb.replace(/e$/, "");
  const twice = /[^aeiou][aeiou][bdgklmnprt]$/.test(verb) && verb.length < 5 ? verb + verb.at(-1) : null;
  const y = /[^aeiou]y$/.test(verb) ? verb.slice(0, -1) : null;
  return [`${root}ed`, `${root}ing`, y ? `${y}ies` : /(?:s|x|z|ch|sh|o)$/.test(verb) ? `${verb}es` : `${verb}s`, y && `${y}ied`, twice && `${twice}ed`, twice && `${twice}ing`].filter(Boolean);
})]);
// These read as nouns more often than as verbs, so only their other forms end a phrase.
const NOUNS = new Set("attacks beats changes claims costs demands designs drives exports forces forms gains lasts limits links loans marks measures offers orders plans points prices processes promises records reports requests results returns shares signs studies supplies supports trades trains votes works building buildings drawing drawings training marketing planning shipping learning banking housing cooking manufacturing processing mining farming funding engineering operating alternating managed written trading lending recycling fishing testing hearing heating cooling lighting parking pricing screening advertising broken hidden frozen quarterly monthly weekly daily family assembly supply".split(" "));
const BASE = new Set(VERBS);
const DATE = /^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|april|june|july|august|september|october|november|december)$/;
const AFTER = /^(?:the|an?|its?|their|his|her|this|that|these|those|our|your|my|them|him|us|you|from|into|than|whether|how|why|le|la|les)$/i;

// Phrases between stop words, verbs and punctuation. Names, repeated words and longer terms count for more.
export function byRules(text, count = 8) {
  const body = text.replace(/^[^:\n]{0,120}\b(?:keywords?|key ?phrases?|key terms)\b[^:\n]{0,80}:\s*/i, "");
  const inside = new Set([...body.matchAll(/(?<=[\p{Ll}\d,;]\s+)\p{Lu}[\p{L}\d'’-]*/gu)].map(([word]) => word));
  const runs = body.split(/[^\p{L}\p{N}\s'’%&+#.-]+|\.(?=\s|$)|\n/u).flatMap((part, piece) => {
    const out = [[]];
    const words = part.trim().split(/\s+/).filter(Boolean);
    for (const [at, raw] of words.entries()) {
      const word = raw.replace(/^['’.-]+|['’.-]+$/g, "").replace(/['’]s$/, "");
      const low = word.toLowerCase();
      const name = /^\p{Lu}/u.test(word) && (at > 0 || inside.has(word) || (/^\p{Lu}/u.test(words[1] ?? "") && !BASE.has(low))) && !STOP.has(low);
      // A verb in its plain form ends a phrase after "to", "can" and the like, or at the start of an order.
      const plain = BASE.has(low) && !name && (/^(?:to|can|could|will|would|must|may|should|not|and|they|we|you|i)$/i.test(words[at - 1] ?? "") || AFTER.test(words[at + 1] ?? "") || /[^s]s$/.test(out.at(-1).at(-1)?.word ?? "") || (out.at(-1).at(-1)?.name && /^(?:\p{Lu}|$)/u.test(words[at + 1] ?? "")) || (at === 0 && !/^(?:is|are|was|were|has|have|of)$/i.test(words[1] ?? "")));
      const turned = !name && NOUNS.has(low) && at > 0 && out.at(-1).length > 0 && AFTER.test(words[at + 1] ?? "") && !/ing$/.test(low);
      const doing = /ing$/.test(low) && /^(?:is|are|was|were|be|been|am|keeps?)$/i.test(words[at - 1] ?? "");
      if (!word || doing || turned || DATE.test(low) || STOP.has(low) || (!name && (((BREAK.has(low) || /..ly$/.test(low)) && !NOUNS.has(low)) || plain)) || /^[\d.,%-]+$/.test(word)) out.push([]);
      else out.at(-1).push({ word: name || /\p{Lu}/u.test(word.slice(1)) ? word : low, name, piece });
    }
    return out.filter((run) => run.length && run.map(({ word }) => word).join("").length > 2).map((run) => (run.length > 4 ? run.slice(-3) : run));
  });
  const often = new Map();
  for (const run of runs) for (const { word } of run) often.set(word.toLowerCase(), (often.get(word.toLowerCase()) ?? 0) + 1);
  const marks = new Map();
  for (const [at, run] of runs.entries()) {
    const label = run.map(({ word }) => word).join(" ");
    const key = label.toLowerCase();
    const worth = run.reduce((sum, { word }) => sum + often.get(word.toLowerCase()), 0) / run.length + Math.min(run.length, 3) * 0.7 + (run.some(({ name }) => name) ? 1 : 0) - (at / runs.length) * 0.6 - (run.length === 1 && label.length < 5 && !run[0].name ? 1 : 0);
    const had = marks.get(key);
    marks.set(key, { label: had?.label ?? label, worth: had ? Math.max(had.worth, worth) + 0.8 : worth });
  }
  const ranked = [...marks].sort((a, b) => b[1].worth - a[1].worth);
  const kept = [];
  for (const [key, { label }] of ranked) if (!kept.some((one) => ` ${one.toLowerCase()} `.includes(` ${key} `) || ` ${key} `.includes(` ${one.toLowerCase()} `))) kept.push(label);
  return kept.slice(0, count);
}

const WORDS = { three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20 };
export const wanted = (text) => {
  const said = text.match(/\b(\d{1,2}|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)\s+(?:\w+\s+){0,3}(?:keywords?|key ?phrases?|key terms|tags|terms)\b/i)?.[1];
  return said ? WORDS[said.toLowerCase()] ?? Number(said) : null;
};

export async function extract({ text, question = "" }, ai) {
  if ((text.match(/\p{L}{2,}/gu) ?? []).length < 3) throw badInput("Send the text to take keywords from.");
  const count = wanted(`${question} ${text.slice(0, 300)}`);
  const request = question && question !== text && !question.includes(text) ? `${text}\n\n[The whole request: ${question}]` : text;
  const found = await askAbout(ai, RULES, request, ({ keywords, topic }) => {
    const list = [...new Map(phrases(keywords, 30, 80).map((term) => [term.toLowerCase(), term])).values()].slice(0, count ?? 12);
    return list.length ? { keywords: list, topic: tidy(topic, 80) || null, judgedBy: SMALL_NAME } : null;
  }, { model: MODEL_SMALL, maxTokens: 1200 }).catch(() => ({ keywords: byRules(text, count ?? 8), topic: null, judgedBy: "word statistics" }));
  if (found.general) return explained(found);
  if (!found.keywords.length) throw badInput("That text has no keywords to take.");
  return { keywords: found.keywords, topic: found.topic, keyword_count: found.keywords.length, judged_by: found.judgedBy, answer: `${found.reply ? `${found.reply} ` : ""}Keywords: ${found.keywords.join(", ")}.${found.topic ? ` The text is about ${found.topic.replace(/\.$/, "")}.` : ""}` };
}
