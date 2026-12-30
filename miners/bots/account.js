import { badInput } from "../../lib/errors.js";
import { clean } from "../../lib/model.js";
import { combined, listed, round, signsIn } from "../../lib/signs.js";
import { edgeCache, fetchJson, whenFree } from "../../lib/upstream.js";

const get = async (host, path, name) => { const { status, data } = await whenFree(() => fetchJson(`https://${host}${path}`, { hosts: [host], name, timeoutMs: 7000, cf: edgeCache(3600) }), [700, 1500, 3000]); return status === 200 ? data : null; };
const days = (iso) => Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 86_400_000));

// What each network's own public record says. "bot" is a declared bot, and null means that the record doesn't say.
async function github(name) {
  const user = await get("api.github.com", `/users/${encodeURIComponent(name)}`, "GitHub");
  return user && { at: "GitHub", name: user.login, bot: user.type === "Bot" ? true : null, made: user.created_at, posts: null, followers: user.followers, following: user.following, bio: user.bio ?? "", extra: `${user.public_repos} public repositories` };
}
async function mastodon(name, host) {
  const user = await get(host, `/api/v1/accounts/lookup?acct=${encodeURIComponent(name)}`, "Mastodon");
  return user && { at: host, name: `@${user.acct}`, bot: Boolean(user.bot), made: user.created_at, posts: user.statuses_count, followers: user.followers_count, following: user.following_count, bio: String(user.note ?? "").replace(/<[^>]+>/g, " ") };
}
async function wikipedia(name) {
  const data = await get("en.wikipedia.org", `/w/api.php?${new URLSearchParams({ action: "query", format: "json", list: "users", ususers: name, usprop: "groups|editcount|registration" })}`, "Wikipedia");
  const user = data?.query?.users?.[0];
  return user?.userid ? { at: "Wikipedia", name: `User:${user.name}`, bot: user.groups?.includes("bot") ? true : /bot\b/i.test(user.name) ? null : false, made: user.registration, posts: user.editcount, followers: null, following: null, bio: "" } : null;
}
async function bluesky(name) {
  const user = await get("public.api.bsky.app", `/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(name)}`, "Bluesky");
  return user?.did ? { at: "Bluesky", name: `@${user.handle}`, bot: user.labels?.some(({ val }) => /bot/i.test(val)) ? true : null, made: user.createdAt, posts: user.postsCount, followers: user.followersCount, following: user.followsCount, bio: user.description ?? "" } : null;
}

// Where an account lives and what it is called.
export function accountIn(text) {
  const m = (pattern) => text.match(pattern);
  const link = m(/\b(?:https?:\/\/)?(?:www\.)?github\.com\/(?:apps\/)?([\w-]+(?:\[bot\])?)/i);
  if (link) return { kind: github, name: link[1] };
  const fediverse = m(/@([\w.-]+)@([\w-]+(?:\.[\w-]+)+)/) ?? (m(/https?:\/\/((?:[\w-]+\.)*(?:mastodon\.\w+|mstdn\.\w+|fosstodon\.org|hachyderm\.io|botsin\.space|mas\.to|infosec\.exchange))\/@([\w.-]+)/i)?.map((one, at, all) => [all[0], all[2], all[1]][at]));
  if (fediverse) return { kind: (name) => mastodon(name, fediverse[2].toLowerCase()), name: fediverse[1] };
  const sky = m(/\bbsky\.app\/profile\/([\w.-]+)/i) ?? m(/@?([\w-]+\.bsky\.social)\b/i);
  if (sky) return { kind: bluesky, name: sky[1] };
  const wiki = m(/\bUser:([^\s?.,;)]+(?: Bot\b)?)/i) ?? (/\bwikipedia|wikimedia\b/i.test(text) ? m(/\b([A-Z][\w-]*(?:[Bb]ot|BOT)(?: [IVX]+| NG)?)\b/) ?? m(/(?:account|user|editor) "?([A-Z][\w-]+)"?/) : null);
  if (wiki) return { kind: wikipedia, name: wiki[1].replaceAll("_", " ") };
  const app = m(/\b([\w-]+\[bot\])/i);
  if (app) return { kind: github, name: app[1] };
  if (/\bgithub\b/i.test(text)) { const name = m(/@([\w-]{2,39})\b/) ?? m(/(?:account|user(?:name)?|handle|profile)\s+(?:is |named |called )?"?([\w-]{2,39})"?/i) ?? m(/"([\w-]{2,39})"/) ?? m(/\b(?:is|does)\s+([\w-]{2,39})\b/i); if (name) return { kind: github, name: name[1] }; }
  return null;
}

const number = (text) => Number(text.replaceAll(",", "").replace(/k$/i, "")) * (/k$/i.test(text) ? 1000 : 1);
// Rates and counts that the text gives.
function counted(text) {
  const signs = [];
  const add = (weight, note, quote) => signs.push({ weight, note, quote: clean(quote, 80) });
  const posts = text.match(/\b(\d[\d,.]*k?)\s*(?:\w+ )?(?:posts?|tweets?|messages?|comments?|replies|retweets?|likes)\s*(?:a|per|every|each|\/|in (?:a|one|the last)?)\s*(?:single )?(day|hour|minute|24 hours?)\b/i) ?? text.match(/\b(?:posts?|tweets?|comments?|repl(?:y|ies))\s*(?:about |roughly |around |up to |over )?(\d[\d,.]*k?)\s*(?:times|posts|tweets)?\s*(?:a|per|every|each|in (?:a|one))\s*(day|hour|minute)\b/i);
  if (posts) { const rate = number(posts[1]) * (/hour$/i.test(posts[2]) ? 24 : /minute/i.test(posts[2]) ? 1440 : 1); if (rate >= 144) add(0.8, "it posts more than any person could keep up", posts[0]); else if (rate >= 50) add(0.55, "it posts very often", posts[0]); else if (rate <= 15) signs.push({ weight: -0.45, note: "it posts at a human pace", quote: posts[0] }); }
  const every = text.match(/\bevery (?:exactly )?(\d+|few|single)?\s*(seconds?|minutes?|hours?)\b/i);
  if (every && /post|tweet|repl|comment|publish|update/i.test(text)) add(/second|minute/i.test(every[2]) ? 0.75 : 0.55, "it posts on a fixed clock", every[0]);
  const following = text.match(/\b(?:follow(?:s|ing))\s*(?:about |over |around )?(\d[\d,.]*k?)\b|\b(\d[\d,.]*k?)\s*following\b/i);
  const followers = text.match(/\b(\d[\d,.]*k?|no|zero|few)\s*followers?\b/i);
  if (following && followers) { const [a, b] = [number(following[1] ?? following[2]), /\d/.test(followers[1]) ? number(followers[1]) : 0]; if (a >= 500 && a > b * 10) add(0.55, "it follows far more accounts than follow it back", `${following[0]}, ${followers[0]}`); else if (b > 200 && b < 1_000_000 && a < b * 3 && a > 20) signs.push({ weight: -0.25, note: "its followers and following are in balance", quote: followers[0] }); }
  return signs;
}
const SIGNS = [
  [0.6, /\b(?:identical|same|duplicate\w*|copy[- ]?past\w*|repeated|near-identical|templated?|word for word|copied)\b.{0,50}\b(?:messages?|posts?|text|comments?|repl(?:y|ies)|tweets?|links?|content|hashtags?|reviews?)\b/i, "it repeats the same text"],
  [0.45, /\b(?:default|no|stock|stolen|ai[- ]generated|blank|generic|egg|gan) (?:profile )?(?:photo|picture|avatar|image|pic)\b|\bno (?:bio|profile (?:photo|picture))\b/i, "its profile is empty or borrowed"],
  [0.4, /\b(?:created|registered|opened|joined|made|account is|only)\b.{0,24}\b(?:yesterday|today|last week|(?:\d|two|three|four|five|six|seven) (?:hours?|days?|weeks?) (?:ago|old)|this week)\b|\b(?:\d+[- ](?:hour|day|week)[- ]old|new(?:ly created)?|brand[- ]new) (?:account|profile)\b/i, "it is a very new account"],
  [0.4, /\b(?:username|handle|name)\b.{0,40}\b(?:random|string of (?:numbers|digits)|digits|numbers|\w*\d{5,})\b|@[a-z]+_?\d{5,}\b/i, "its name ends in random digits"],
  [0.6, /\b(?:24\/7|24 hours a day|around the clock|day and night|never sleeps?|no (?:sleep|breaks?|gaps?|pauses?)|without (?:a )?(?:break|pause|sleep\w*))\b/i, "it is active round the clock"],
  [0.55, /\b(?:within|in under|in less than|instant\w*|immediately|in) ?(?:a |one |two |\d+ )?(?:seconds?|second|milliseconds?)?\b.{0,20}\b(?:of (?:each|every|a|the)|repl(?:y|ies)|respon\w+)\b.{0,30}\b(?:post|tweet|mention|message|keyword)?/i, "it answers within seconds"],
  [0.55, /\b(?:hundreds|thousands|dozens|network|cluster|group|swarm|\d{2,}) of (?:\w+ ){0,2}accounts?\b.{0,80}\b(?:same|identical|together|coordinat\w*|simultaneous\w*|at once|same time|same minute)\b/i, "it moves together with other accounts"],
  [0.45, /\b(?:only|just|nothing but|mostly|constantly|every post) (?:\w+ ){0,3}(?:retweets?|reposts?|shares?|links?|promot\w+|ads?|advert\w*|crypto|spam|affiliate|giveaways?|hashtags?)\b/i, "it only reposts or promotes"],
  [0.7, /\b(?:api client|automation (?:tool|software|script)|scheduler|script(?:ed)?|headless|selenium|puppeteer|cron|posted via (?:api|ifttt|zapier|buffer))\b/i, "it posts through software"],
  [0.9, /\b(?:automated account|labell?ed (?:as )?(?:a )?(?:bot|automated)|says (?:it is|it's) a bot|i(?:'m| am) a bot|beep boop|bot flag|declared bot|"?bot"? (?:in|tag) (?:its|the) (?:bio|profile))\b/i, "it says that it is automated"],
];
const HUMAN = [
  [0.5, /\b(?:personal|family|holiday|vacation|pet|dog|cat|selfies?|original|varied|different topics|jokes?|opinions?|photos? (?:of|from))\b.{0,40}\b(?:photos?|pictures?|posts?|stories|updates|topics|content|friends|kids|life)?\b/i, "it shares personal or varied posts"],
  [0.5, /\b(?:replies|responds|argues|jokes|talks|chats|conversations?|engages|answers questions)\b.{0,50}\b(?:friends|people|thoughtful\w*|in detail|naturally|context|others|threads?|sarcas\w*|typos?|back and forth)\b|\btypos?\b/i, "it holds real conversations"],
  [0.4, /\b(?:sleeps?|night(?:s)? off|quiet (?:at|over)? ?night|office hours|daytime|gaps? (?:at|over)? ?(?:night|weekends?)|irregular(?:ly)?|weekends? off)\b/i, "it keeps human hours"],
  [0.45, /\b(?:\d+|ten|eight|five|several|many)[- ]years?(?:[- ]old| ago)?\b|\b(?:since|joined in|created in|from) 20(?:0\d|1\d|2[0-3])\b|\bverified\b/i, "it is long established"],
];
const TERMS = [
  [/\b(?:difference|good bots?|types? of|kinds? of)\b/i, "Not every bot is harmful. Declared bots post weather, news or fixes and say what they are. Social bots pose as people to spread spam, scams or opinions, and cyborg accounts mix a person with automation."],
  [/\b(?:how (?:do|can|to|does)|signs?|detect\w*|spot|tell (?:if|whether)|identify|red flags?|methods?|botometer)\b/i, "The strongest signs of a social bot are very high or perfectly regular posting, activity round the clock, the same text from many accounts, replies within seconds, an empty or stolen profile, a new account with random digits in its name, and following far more accounts than follow back. No single sign is proof: score several together, look at timing and at links between accounts, and expect some false alarms on heavy human users."],
  [/\b(?:what (?:is|are)|define|meaning)\b/i, "A social bot is an account run wholly or partly by software that posts, likes or follows as a person would. A botnet is many of them under one controller."],
];

export async function judgeAccount({ account, question = "" }) {
  const text = clean([question && !account.includes(question) ? question : "", account].filter(Boolean).join("\n"), 6000);
  if (!/[\p{L}\d]{2}/u.test(text)) throw badInput("Name the account, or describe how it posts.");
  const bare = account.trim().replace(/^@/, "");
  const place = accountIn(text) ?? (/^[\w-]{2,39}(?:\[bot\])?$/.test(bare) && !/\b(?:twitter|x\.com|instagram|facebook|tiktok|reddit|telegram|youtube)\b/i.test(text) ? { kind: github, name: bare, guess: true } : null);
  const record = place ? await place.kind(place.name).catch(() => null) : null;
  const told = [...counted(text), ...signsIn(text, SIGNS)];
  const human = [...signsIn(text, HUMAN), ...told.filter(({ weight }) => weight < 0).map((sign) => ({ ...sign, weight: -sign.weight }))];
  const bot = told.filter(({ weight }) => weight > 0);
  if (!record && !bot.length && !human.length) {
    const term = TERMS.find(([pattern]) => pattern.test(text));
    if (term && !place) return { account: null, verdict: "explanation", is_bot: null, bot_score: null, signals: [], confidence: 0.8, answer: term[1] };
  }
  const name = record?.name ?? place?.name ?? text.match(/@[\w.-]+/)?.[0] ?? null;
  if (record) {
    if (record.posts > 0 && record.made) { const rate = record.posts / days(record.made); if (rate >= 144) bot.push({ weight: 0.75, note: `it averages ${Math.round(rate)} posts a day over its life` }); else if (rate >= 50) bot.push({ weight: 0.35, note: `it averages ${Math.round(rate)} posts a day` }); }
    if (/\b(?:bot|automated|unofficial feed|auto-?posts?|rss)\b/i.test(record.bio)) bot.push({ weight: 0.8, note: "its own description says that it is automated" });
    if (/(?:^|[^a-z])bot(?:$|[^a-z])|[a-z]bot$|Bot\b|\[bot\]/.test(record.name)) bot.push({ weight: 0.6, note: "its name says bot" });
    if (record.bot === true) bot.push({ weight: 0.97, note: `${record.at} marks it as a bot account` });
    if (record.bot === false) human.push({ weight: 0.5, note: `${record.at} doesn't mark it as a bot` });
    if (days(record.made) > 1500 && record.bot !== true) human.push({ weight: 0.3, note: `it was opened in ${record.made.slice(0, 4)}` });
  } else if (/\[bot\]$|(?:^|[\s_])bot\b|[a-z]Bot\b|_bot\b/.test(name ?? "")) bot.push({ weight: 0.7, note: "its name says bot" });
  const score = bot.length ? combined(bot, bot.some(({ weight }) => weight >= 0.9) ? [] : human) : human.length || record ? 0.12 : 0.4;
  const verdict = bot.some(({ weight }) => weight >= 0.9) ? "automated account" : score >= 0.6 ? "likely bot" : score >= 0.35 ? "can't tell" : "likely human";
  const who = name ? `${name}${record ? ` on ${record.at}` : ""}` : "This account";
  const yes = /^\W*(?:is|are|does|could|would|do)\b/i.test(question || account);
  const asksHuman = /\b(?:human|real person|genuine|a person)\b/i.test(question || account) && !/\bbots?\b|automated/i.test(question || account);
  const lead = !yes || verdict === "can't tell" ? "" : (score >= 0.6) !== asksHuman ? "Yes. " : "No. ";
  const facts = record ? ` ${record.at} record: opened ${record.made?.slice(0, 10) ?? "on an unknown day"}${record.posts !== null && record.posts !== undefined ? `, ${record.posts.toLocaleString("en-US")} ${record.at === "Wikipedia" ? "edits" : "posts"}` : ""}${record.followers !== null && record.followers !== undefined ? `, ${record.followers.toLocaleString("en-US")} followers, following ${record.following.toLocaleString("en-US")}` : ""}${record.extra ? `, ${record.extra}` : ""}.` : "";
  const why = (signs) => listed(signs.slice(0, 6).map(({ note, quote }) => `${note}${quote ? ` ("${quote}")` : ""}`));
  const line = { "automated account": `${who} is an automated account`, "likely bot": `${who} is probably a bot`, "likely human": `${who} is probably run by a person`, "can't tell": `${who} can't be called a bot or a person from this` }[verdict];
  return {
    account: name, verdict, is_bot: verdict === "can't tell" ? null : score >= 0.6, bot_score: round(Math.min(0.99, score)), signals: [...bot, ...human].map(({ note }) => note), confidence: round(Math.min(0.97, 0.5 + Math.abs(score - 0.5))),
    answer: `${lead}${line}, with a bot score of ${round(Math.min(0.99, score))} out of 1.${bot.length ? ` For a bot: ${why(bot)}.` : ""}${human.length ? ` For a person: ${why(human)}.` : ""}${facts}${!record && place && !place.guess && !told.length ? " I couldn't read its public record just now." : ""}${verdict === "can't tell" ? " Send its posting rate, age, followers and some of its posts for a firmer view." : ""}`,
  };
}
