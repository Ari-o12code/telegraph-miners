import { badInput } from "../../lib/errors.js";
import { clean } from "../../lib/model.js";
import { round } from "../../lib/signs.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";

const COMMON = new Set("a an the of to in on at by for with from as is are was were be been being it its this that these those and or but not no so if then than which who whom whose what when where while do does did has have had can could will would may might must shall should i you he she we they them his her their our your my me us him also into over under about up down out very more most such there here all any some each both other only own same too just".split(" "));
const SAME = [["big", "large", "huge", "major", "enormous"], ["small", "little", "tiny", "minor"], ["quick", "fast", "rapid", "swift"], ["leap", "jump", "bound", "hop"], ["begin", "start", "commence"], ["end", "finish", "conclude", "stop"], ["show", "demonstrate", "reveal", "indicate"], ["important", "significant", "crucial", "key", "vital", "essential"], ["use", "utilize", "employ", "apply"], ["make", "create", "produce", "generate"], ["help", "assist", "aid", "support"], ["increase", "rise", "grow", "raise", "boost"], ["decrease", "reduce", "fall", "drop", "decline", "lower"], ["buy", "purchase", "acquire"], ["people", "person", "human", "individual"], ["cause", "lead", "drive", "trigger"], ["change", "alter", "modify", "shift", "transform"], ["get", "obtain", "receive", "gain"], ["think", "believe", "consider"], ["say", "state", "claim", "note"], ["find", "discover", "detect"], ["build", "construct", "erect"], ["car", "vehicle", "automobile"], ["lazy", "idle", "sluggish"], ["energy", "power"], ["plant", "vegetation", "flora"], ["sunlight", "light", "solar"], ["world", "globe", "earth", "planet", "global"], ["climate", "weather"], ["company", "firm", "business"], ["city", "town", "urban"], ["country", "nation", "state"], ["old", "ancient", "aged"], ["kill", "slay", "murder"], ["beautiful", "lovely", "pretty"], ["difficult", "hard", "tough"], ["job", "work", "employment"], ["students", "pupil", "learner"], ["teacher", "educator", "instructor"], ["doctor", "physician"], ["turn", "convert"], ["famous", "renowned", "well-known"], ["fox", "vixen"], ["dog", "hound", "canine"]];
const stem = (word) => word.replace(/(?:ational|ization|isation)$/, "ate").replace(/(?:ing|edly|ed|ies|es|s|ly)$/, "").replace(/(.)\1$/, "$1").replace(/e$/, "") || word;
const GROUP = new Map(SAME.flatMap((words) => words.map((word) => [stem(word), stem(words[0])])));
const wordsOf = (text) => text.toLowerCase().normalize("NFKD").replace(/\p{M}|['’]/gu, "").match(/[\p{L}\p{N}]+/gu) ?? [];
const keyOf = (words) => new Set(words.filter((word) => !COMMON.has(word) && word.length > 1).map((word) => GROUP.get(stem(word)) ?? stem(word)));
const grams = (words, size) => words.slice(0, Math.max(0, words.length - size + 1)).map((_, at) => words.slice(at, at + size).join(" "));

// How much of one text stands in another: word for word, and in its ideas.
export function overlap(text, source) {
  const [a, b] = [wordsOf(text), wordsOf(source)];
  const size = Math.min(4, a.length, b.length);
  const known = new Set(grams(b, size));
  const covered = new Set();
  grams(a, size).forEach((gram, at) => { if (known.has(gram)) for (let i = 0; i < size; i += 1) covered.add(at + i); });
  const runs = []; let open = [];
  for (let at = 0; at <= a.length; at += 1) { if (covered.has(at)) open.push(a[at]); else if (open.length) { runs.push(open); open = []; } }
  const [ka, kb] = [keyOf(a), keyOf(b)];
  const shared = [...ka].filter((word) => kb.has(word));
  const whole = [...new Set(a)].filter((word) => !COMMON.has(word) && kb.has(GROUP.get(stem(word)) ?? stem(word)));
  return { copied: a.length ? covered.size / a.length : 0, ideas: ka.size ? shared.length / ka.size : 0, shared: whole, longest: runs.sort((x, y) => y.length - x.length)[0]?.join(" ") ?? "", count: a.length };
}

const SOURCE = /(?:^|[\n.;?!"”'’ ])\(?(?:the )?(?:original(?: text| passage| source| sentence| work| version)?|source(?: text| passage| material)?|reference(?: text)?|(?:text|passage|document|sample|paragraph|sentence|version|essay|abstract) (?:a|1|one)|first (?:text|passage|document|sentence))\)?\s*(?:reads|says|is)?\s*[:=]\s*/i;
const COPY = /(?:^|[\n.;?!"”'’ ])\(?(?:the )?(?:submi(?:tted|ssion)(?: text| passage| essay| work)?|suspect(?:ed)?(?: text| passage| copy)?|cop(?:y|ied)(?: text)?|student(?:'s|’s)?(?: text| essay| submission| version| work| paper)?|candidate(?: text)?|rewrit(?:e|ten)(?: text| version)?|paraphrased?(?: text| version)?|(?:text|passage|document|sample|paragraph|sentence|version|essay|abstract) (?:b|2|two)|second (?:text|passage|document|sentence)|new (?:text|version)|text to check|my (?:text|version|essay))\)?\s*(?:reads|says|is)?\s*[:=]\s*/i;
const unquote = (text) => clean(text, 8000).replace(/^["“'‘]+|["”'’]+$/g, "").trim();
export function pairIn(text) {
  const [s, c] = [SOURCE.exec(text), COPY.exec(text)];
  if (s && c) return s.index < c.index ? { source: unquote(text.slice(s.index + s[0].length, c.index)), copy: unquote(text.slice(c.index + c[0].length)) } : { copy: unquote(text.slice(c.index + c[0].length, s.index)), source: unquote(text.slice(s.index + s[0].length)) };
  const quoted = [...text.matchAll(/"([^"]{12,})"|“([^”]{12,})”|(?:^|[\s:(])'((?:[^']|'(?=\w)){12,})'(?=[\s.,;:?!)]|$)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
  if (quoted.length === 2) return { source: quoted[0], copy: quoted[1] };
  return null;
}

async function find(host, phrase) {
  const { data } = await whenFree(() => fetchJson(`https://${host}/w/api.php?${new URLSearchParams({ action: "query", format: "json", generator: "search", gsrsearch: `"${phrase}"`, gsrlimit: "2", prop: "extracts", explaintext: "1", exlimit: "1" })}`, { hosts: [host], name: "Wikipedia", timeoutMs: 8000, maxBytes: 1_500_000, cf: edgeCache(3600) }), [700, 1500, 3000]);
  return Object.values(data?.query?.pages ?? {}).sort((x, y) => x.index - y.index).map(({ title, extract }) => ({ title, extract: extract ?? "", host }));
}
async function lookUp(text) {
  const words = text.replace(/["“”()[\]{}:;]/g, " ").split(/\s+/).filter(Boolean);
  const size = Math.min(8, words.length);
  const starts = [...new Set([Math.floor(words.length / 3), Math.floor((words.length - size) * 0.8), 0])].filter((at) => at >= 0 && at + size <= words.length).slice(0, 3);
  for (const at of starts) {
    const phrase = words.slice(at, at + size).join(" ").replace(/[.,!?]+/g, " ").replace(/\s+/g, " ").trim();
    for (const pages of await Promise.all([find("en.wikipedia.org", phrase), find("en.wikisource.org", phrase)].map((one) => one.catch(() => [])))) for (const page of pages) {
      const seen = page.extract ? overlap(text, page.extract) : null;
      return { ...page, phrase, seen: seen && seen.copied > 0.15 ? seen : null };
    }
  }
  return null;
}

const TERMS = [
  [/\bself[- ]?plagiari\w+/i, "Self-plagiarism is reusing your own earlier work as if it were new, such as handing in one essay twice or publishing the same data again. Cite the earlier work and ask the teacher or editor first."],
  [/\bmosaic|patch ?writ\w+/i, "Mosaic plagiarism, or patchwriting, weaves phrases from a source into your own sentences or swaps a few words, without quotation marks. It counts as plagiarism even with a citation, because the wording still belongs to the source."],
  [/\bcommon knowledge\b/i, "Common knowledge, such as a capital city or a well-known date, needs no citation. The exact words someone used to state it still do, and so do findings, figures and opinions that belong to a source."],
  [/\b(?:chatgpt|ai[- ](?:generated|written)|llm|gpt)\b/i, "Handing in AI-written text as your own is misconduct under most schools' and journals' rules unless it is allowed and declared. An overlap check can miss it, because the text is newly made, and AI detectors give false alarms, so neither is proof alone."],
  [/\b(?:difference|versus|vs\.?)\b.{0,60}\bcopyright|copyright.{0,60}\b(?:difference|versus|vs\.?|plagiarism)\b/i, "Plagiarism is an ethical wrong: passing off someone's words or ideas as your own, even when they are free to use. Copyright infringement is a legal wrong: copying a protected work without permission, even when you name its author."],
  [/\bparaphras\w+/i, "Paraphrasing is honest when you restate the idea in your own words and structure and cite the source. Keeping the source's sentence shape while swapping synonyms, or leaving out the citation, is plagiarism."],
  [/\b(?:avoid|prevent|how (?:do|can|to))\b/i, "To avoid plagiarism, put copied words in quotation marks, cite every borrowed idea, figure and image, paraphrase in your own structure, and keep notes of what came from where. To check for it, compare the text with its likely sources and look for shared runs of words, the same order of ideas and missing citations."],
  [/\b(?:percent\w*|similarity (?:score|index|report)|turnitin|acceptable|threshold|%)\b/i, "No single similarity score proves plagiarism. Many schools look closely above about 15% to 25%, but quotes, references and stock phrases raise the figure, and one copied paragraph in a long paper can sit below it. What counts is what matches and whether it is credited."],
  [/\bplagiari\w+/i, "Plagiarism is presenting someone else's words, ideas or work as your own without credit. The main kinds are direct copying, mosaic or patchwork copying, close paraphrase without a citation, false citation, and self-plagiarism."],
];
const cites = (text) => /\((?:[\p{Lu}][\p{L}'-]+[^()]{0,40},? ?(?:18|19|20)\d\d[^()]{0,12}|p\. ?\d+)\)|\[\d{1,3}\]|\baccording to [\p{Lu}]|\b(?:as|in the words of) [\p{Lu}][\p{L}]+ (?:wrote|writes|said|put it|notes?|argues?)|\bdoi\b/u.test(text);
const out = (verdict, score, confidence, evidence, answer, source = null) => ({ verdict, plagiarized: verdict === "plagiarism" || verdict === "likely plagiarism", similarity_pct: Math.round(score * 100), confidence: round(confidence), source, evidence, answer });

export async function checkCopy({ text, source, question = "" }) {
  const all = [question && !text.includes(question) ? question : "", text].filter(Boolean).join("\n");
  if (!/\p{L}{2}/u.test(text)) throw badInput("Send the text to check, with its source if you have one.");
  const pair = source ? { source: unquote(source), copy: unquote(text) } : pairIn(all);
  const asked = /^\W*(?:is|are|does|did|has|was|would|could|check whether|can)\b|\?/i.test(all);
  if (pair && pair.copy && pair.source) {
    const seen = overlap(pair.copy, pair.source);
    const quotes = all.includes(`"${pair.copy}`) && /["“][^"“”]{12,}["”]/.test(pair.copy);
    const credit = cites(pair.copy);
    const share = `${Math.round(seen.copied * 100)}% of the words stand in runs shared with the source`;
    const run = seen.longest ? `The longest shared run is "${clean(seen.longest, 160)}" (${seen.longest.split(" ").length} words).` : "";
    const ideas = `${Math.round(seen.ideas * 100)}% of its key words or their synonyms${seen.shared.length ? `, such as ${seen.shared.slice(0, 5).join(", ")},` : ""} come from the source`;
    const evidence = [share, ideas, credit ? "it names a source" : "it names no source"];
    const yes = asked ? "Yes. " : "", no = asked ? "No. " : "";
    if (credit && (quotes || /["“][^"”]{12,}["”]/.test(pair.copy))) return out("quoted with credit", Math.max(seen.copied, seen.ideas * 0.6), 0.85, evidence, `${no}The second text quotes its source and credits it, so this is not plagiarism. ${share}. ${run}`);
    if (seen.copied >= 0.85) return out("plagiarism", seen.copied, 0.97, evidence, `${yes}The text is ${seen.copied > 0.985 ? "a word-for-word copy" : "an almost word-for-word copy"} of the source: ${share}. ${run} ${credit ? "It names a source, but copied words also need quotation marks." : "It has no quotation marks and names no source, so it is plagiarism."}`);
    if (seen.copied >= 0.35) return out("plagiarism", Math.max(seen.copied, seen.ideas * 0.8), 0.88, evidence, `${yes}Large parts are copied with small changes: ${share}, and ${ideas}. ${run} ${credit ? "It names a source, but the copied words need quotation marks." : "Without quotation marks or a citation, this is plagiarism of the patchwork kind."}`);
    if (seen.ideas >= 0.45 && seen.shared.length >= 3) return out(credit ? "paraphrase with credit" : "likely plagiarism", Math.max(seen.copied, seen.ideas * 0.85), 0.75, evidence, credit ? `${no}This is a paraphrase that credits its source. Little is copied word for word: ${share}. ${ideas}.` : `${yes}This is a close paraphrase: few runs are copied word for word (${share}), but ${ideas}. ${run ? `${run} ` : ""}Without a citation this counts as plagiarism.`);
    if (seen.ideas >= 0.3 && seen.shared.length >= 3) return out("some overlap", seen.ideas * 0.7, 0.6, evidence, `The texts share a subject but the wording is mostly its own, so this is not clear plagiarism. ${share}, and ${ideas}. If the idea came from the source, a citation is still due.`);
    return out("no plagiarism found", Math.max(seen.copied, seen.ideas * 0.5), 0.9, evidence, `${no}I find no sign that the second text was copied. Only ${Math.round(seen.copied * 100)}% of its words stand in runs shared with the source, and ${Math.round(seen.ideas * 100)}% of its key words appear there.`);
  }
  const quoted = all.match(/["“]([^"”]{25,})["”]/)?.[1] ?? all.match(/(?:text|passage|paragraph|sentence|following|essay|this)\s*[:=]\s*([\s\S]{25,})$/i)?.[1];
  const alone = unquote(quoted ?? text.replace(/^[^.?!:\n]{0,120}\bplagiari\w+[^.?!:\n]{0,60}[.?!:]\s*/i, "").replace(/\s*[^.?!\n]{0,80}\b(?:plagiari\w+|copied|original)\b[^.?!\n]{0,60}\?\s*$/i, ""));
  const term = TERMS.find(([pattern]) => pattern.test(all));
  if (!quoted && term && (wordsOf(alone).length < 12 || /^\W*(?:what|how|is it|why|explain|define|can)\b/i.test(all))) return out("explanation", 0, 0.85, [], term[1]);
  if (wordsOf(alone).length < 6) throw badInput("Send at least a full sentence, or the text and its source.");
  const found = await lookUp(alone);
  if (found) {
    const place = `"${found.title}" on ${/wikisource/.test(found.host) ? "Wikisource" : "Wikipedia"}`;
    const score = found.seen?.copied ?? Math.min(1, found.phrase.split(" ").length / wordsOf(alone).length);
    if (cites(alone)) return out("matches a named source", score, 0.7, [`the phrase "${found.phrase}" is in ${place}`], `This wording also stands in ${place}. The text names a source, so check that the copied words are in quotation marks.`, found.title);
    return out(score >= 0.4 ? "plagiarism" : "likely plagiarism", Math.max(score, 0.4), score >= 0.4 ? 0.92 : 0.75, [`the phrase "${found.phrase}" is in ${place}`], `${asked ? "Yes. " : ""}The text matches ${place}. ${found.seen ? `${Math.round(found.seen.copied * 100)}% of its words stand in runs shared with that page, the longest being "${clean(found.seen.longest, 160)}".` : `The exact phrase "${found.phrase}" stands there.`} Used without quotation marks and credit, this is plagiarism.`, found.title);
  }
  return out("no match found", 0, 0.6, ["no exact phrase was found in Wikipedia or Wikisource"], "I found no copy of this wording in Wikipedia or Wikisource, so I have no evidence of plagiarism. That covers those two libraries only. Send the suspected source to compare the two texts word for word.");
}
