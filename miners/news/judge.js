import { MODEL_NAME, MODEL_SMALL, SMALL_NAME, ask, tidy } from "../../lib/model.js";

const SORT = /\b(?:categor(?:y|ies|i[sz]e)|classif(?:y|ied|ication)|(?:which|what) (?:news )?(?:section|desk|beat|genre|vertical|type|kind) |label (?:this|the)|tag (?:this|the) (?:story|headline|article)|sort (?:this|the) (?:story|headline|article)|(?:belongs?|fits?|filed?) (?:in|into|under|to) (?:which|what))/i;
const ABOUT_ONE = /\b(?:this|the|that|following) (?:news )?(?:story|headline|article|item|title|piece)\b/i;
const LOOKUP = /\b(?:headlines?|news|stories|updates?|developments?|happening|going on|reported?|coverage|announce\w*|latest|breaking)\b/i;
const THINK = /\b(?:why|should(?:n't)?|would|could|how (?:do|does|did|can|should|would|might|to)|explain|(?:which|what) (?:\w+ )?(?:steps?|checks?|rules?|policy|principles?|practices?|standards?|process)|best practice|difference between|risks?|bias\w*|clickbait|misleading|neutral|rewrite|rephrase|fact.?check\w*|verif(?:y|ied|ication)|trustworth\w*|credib\w*|reliab\w*|editor(?:s|ial)?|ethic\w*|suppose|imagine|scenario|what (?:is|are) the (?:tone|sentiment|main (?:idea|claim|point)))\b/i;
const MORE = /\bwhy\b|\bwhat should\b|\b(?:summar\w*|state|say|tell me|explain|describe|identify|name|note)\s+(?:who|what|when|where|why|how|whether|which|the|it|them|briefly|in)\b|\b(?:who|when|where|how (?:many|much|long))\b|\bwhat (?:did|does|was|were|has|have)\b|\bdevelopments?\b|\bwhat(?:'s| is| has) (?:happen\w*|going on|changed)\b/i;

const SECTIONS = [
  ["Sports", /\b(?:match|cup|league|goals?|coach|olympi\w*|playoffs?|tournament|striker|quarterback|nba|nfl|fifa|uefa|grand prix|tennis|cricket|rugby|marathon|championships?|season opener|pitcher|innings?|home run|batsman|bowler|goalkeeper|midfielder|sprinter|grand slam|boxing|golfer|coaches|playoff|relegat\w*|knockout|transfer window)\b/i],
  ["Health", /\b(?:health|hospitals?|vaccin\w*|virus|disease|cancer|patients?|drug trial|outbreak|doctors?|nurses?|diabetes|flu|mental|surge(?:ry|ons?)|transplants?|obesity|medicines?|clinics?|dementia|asthma|therap\w*)\b/i],
  ["Food and drink", /\b(?:recipes?|cook\w*|restaurants?|chefs?|wines?|beers?|cocktails?|coffee|bak(?:e|ing|ery)|menus?|cuisine|desserts?|cheese)\b/i],
  ["Travel", /\b(?:travel\w*|tourists?|tourism|hotels?|airlines?|flights?|cruises?|beaches|destinations?|passports?|holidaymakers?|ferr(?:y|ies)|airports?|trains?|islands?|resorts?|sightseeing)\b/i],
  ["Technology", /\b(?:ai|app|apps|software|smartphones?|iphone|android|chips?|chipmaker|startups?|cyber\w*|hack\w*|robot\w*|google|apple|microsoft|openai|meta|data cent(?:er|re)s?|quantum|5g)\b/i],
  ["Science", /\b(?:scientists?|researchers?|nasa|telescope|planet|fossils?|physic\w*|genom\w*|species|asteroid|spacecraft|moon|mars|dna|astronom\w*)\b/i],
  ["Environment", /\b(?:climate|emissions?|wildfires?|floods?|hurricane|drought|renewables?|solar|wind farm|conservation|pollution|deforestation)\b/i],
  ["Entertainment", /\b(?:films?|movies?|actors?|actress|albums?|singers?|concerts?|oscars?|grammys?|tv|netflix|box office|celebrit\w*|festival|broadway|premiere)\b/i],
  ["Business", /\b(?:shares?|stocks?|profits?|revenue|earnings|merger|acqui\w*|banks?|inflation|interest rates?|markets?|economy|ceo|tariffs?|jobs report|oil prices?|investors?|retailers?|sales)\b/i],
  ["Crime", /\b(?:police|murder|arrest\w*|charged|jailed|sentenced|robbery|fraud|shooting|suspects?|trial|court)\b/i],
  ["Politics", /\b(?:president|prime minister|parliament|senate|congress|elections?|votes?|ministers?|governor|lawmakers?|bill|policy|campaign|democrats?|republicans?|labour)\b/i],
  ["World", /\b(?:war|ceasefire|troops|united nations|un|embassy|border|refugees?|treaty|sanctions|missiles?)\b/i],
  ["Lifestyle", /\b(?:fashion|home decor|gardening|relationships?|parenting|gifts?|style|wellness|pets?)\b/i],
];

// What a request wants: a headline sorted, a question reasoned out, headlines with something said about them, or headlines.
export function wants(topic, question) {
  const text = `${question || topic}`;
  if (ABOUT_ONE.test(text) && SECTIONS.filter(([name]) => new RegExp(`\\b${name.replace(/s$/, "s?")}\\b`, "i").test(text)).length > 1) return "sort";
  if (SORT.test(text) && (ABOUT_ONE.test(text) || /["“:]/.test(text) || (question && topic.split(/\s+/).length > 3))) return "sort";
  if (THINK.test(text) && (/\b(?:an?|the|your|any) (?:\w+ )?(?:news ?room|site|paper|editor|journalist|reporter|feed|outlet|publisher|aggregator|reader|headline|article|story)\b/i.test(text) || /^\s*(?:why|how) (?:should|would|can|do|does|did)\b/i.test(text) || !LOOKUP.test(text))) return "think";
  return question && MORE.test(question) ? "tell" : "list";
}

const headlineIn = (topic, question) => {
  const quoted = `${question} ${topic}`.match(/["“]([^"”]{8,400})["”]/)?.[1];
  if (quoted) return quoted;
  if (question && !SORT.test(topic) && topic !== question && topic.split(/\s+/).length > 2) return topic;
  return (question || topic).match(/:\s*(.{8,400})$/s)?.[1] ?? topic;
};

const SORTING = `You sort a news headline into a news category.
- If the request lists categories, choose one of those, word for word. Otherwise use a usual news section, such as World, Politics, Business, Technology, Science, Health, Sports, Entertainment, Food and drink, Travel, Lifestyle, Environment or Crime.
- Judge what the story is about, not single words in it.
Fields: "category": the category. "why": one short sentence that names what in the headline shows it. "second": a close second category, or null.`;

export async function sortHeadline(topic, question, ai) {
  const headline = tidy(headlineIn(topic, question), 400);
  const found = await ask(ai, SORTING, `[Headline: ${headline}]\n[Request: ${question || topic}]`, ({ category, why, second }) => {
    const name = tidy(category, 60).replace(/\.$/, "");
    return name ? { category: name, why: tidy(why, 300), second: tidy(second === "null" ? "" : second, 60) || null, judged_by: SMALL_NAME } : null;
  }, { model: MODEL_SMALL, maxTokens: 900 }).catch(() => {
    const asked = question.toLowerCase();
    const fits = SECTIONS.map(([name, words]) => [name, headline.match(new RegExp(words.source, "gi"))]).filter(([, hits]) => hits).sort((a, b) => b[1].length - a[1].length);
    const [name, hits] = fits.find(([one]) => asked.includes(one.toLowerCase())) ?? fits[0] ?? ["General news", []];
    return { category: name, why: hits.length ? `It speaks of ${[...new Set(hits.map((hit) => hit.toLowerCase()))].slice(0, 3).join(", ")}.` : "Nothing in it points to one section.", second: fits.find(([one]) => one !== name)?.[0] ?? null, judged_by: "word lists" };
  });
  return {
    topic: headline, category: found.category, headlines: [], urls: [], top_headline: headline, sources: [], judged_by: found.judged_by,
    answer: `This story belongs in ${found.category}. ${found.why}${found.second && found.second.toLowerCase() !== found.category.toLowerCase() ? ` A close second would be ${found.second}.` : ""}`,
  };
}

const TELLING = `You answer a question about the news.
- The notes are real headlines with their outlet and date, and sometimes the first lines of the story. A figure in the story itself beats one worked out or read elsewhere. For anything recent, state only what the notes say, and name the outlet. Never invent an event, a figure, a quote or a date.
- If the notes don't hold what was asked, say so in one sentence, then give the nearest that they do hold.
- If the question is about how news should be gathered, checked, labelled or presented, answer it from sound editorial practice: name the step or principle, say why it applies here and what should have happened.
- The first sentence is the answer itself. Then two to four sentences that support it. Answer every part of the question.
Field: "answer": the full reply in plain sentences.`;

// A question answered in sentences, from the headlines found and Wikipedia. Null when the model can't be asked.
export async function tell(question, headlines, notes, ai, today, deep) {
  const lines = headlines.slice(0, 10).map((line) => `- ${line}`).join("\n");
  const text = [question, lines && `[Headlines found]\n${lines}`, notes.length && `[Wikipedia] ${notes.map(({ title, text: body }) => `${title}: ${body}`).join(" | ").slice(0, 5000)}`, `[Today is ${today}.]`].filter(Boolean).join("\n\n");
  return ask(ai, TELLING, text, ({ answer }) => {
    const body = tidy(answer, 1800);
    return body.length > 20 ? { answer: body, judged_by: deep ? MODEL_NAME : SMALL_NAME } : null;
  }, deep ? { maxTokens: 1600 } : { model: MODEL_SMALL, maxTokens: 1300 }).catch(() => null);
}
