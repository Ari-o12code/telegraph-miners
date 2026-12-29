// Build the headline table for the news miner from GDELT's open article list: the last 7 days, known outlets only.
import { writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { OUTLETS } from "../miners/news/outlets.js";

const DAYS = 7;
const MOST = 34_000;
const MINUTE = 60_000;
const HOST = "https://data.gdeltproject.org/gdeltv3/gal/";
const JUNK = /\b(?:horoscopes?|zodiac|crosswords?|wordle|quordle|connections hints?|lottery results?|powerball|obituar\w*|coupons?|promo codes?|discount codes?|sudoku|jumble|tarot|sponsored|advertorial|photos? of the day|quiz|podcast:|watch live|live updates? here)\b/i;
const PAGES = /\/(?:topics?|tags?|authors?|category|categories|series|live-tv|newsletters?|puzzles)\//i;
// Other names a reader may use for what a story is about.
const TAGS = [
  ["eu", /\bEU\b|\bEuropean Union\b|\bBrussels\b|\bEuropean Commission\b/], ["whorg", /\bWHO\b|\bWorld Health Organi[sz]ation\b|\bTedros\b/], ["unorg", /\bUN\b|\bU\.N\.|\bUnited Nations\b|\bGuterres\b/],
  ["usa america", /\bUS\b|\bU\.S\.|\bUnited States\b|\bAmerica\b/], ["uk britain", /\bUK\b|\bU\.K\.|\bBrit(?:ain|ish)\b/], ["uae", /\bUAE\b|\bEmirat\w+|\bDubai\b|\bAbu Dhabi\b/], ["south africa african", /\bSouth Africa\w*|\bRamaphosa\b/],
  ["ai", /\bA\.?I\b|\bartificial intelligence\b|\bChatGPT\b|\bchatbots?\b/i], ["evs", /\bEVs?\b|\belectric (?:vehicles?|cars?)\b/i], ["cryptocurrency crypto cryptocurrencies", /\bcrypto\w*|\bbitcoin\b|\bethereum\b|\bstablecoins?\b/i], ["fed", /\bFed\b|\bFederal Reserve\b|\bPowell\b|\bFOMC\b/],
  ["space exploration", /\bNASA\b|\bSpaceX\b|\brockets?\b|\bastronauts?\b|\bspacecraft\b|\bmoon (?:mission|landing)\b|\bISRO\b|\blunar\b|\bBlue Origin\b/i], ["climate change global warming", /\bclimate\b|\bglobal warming\b|\bemissions\b/i], ["renewable energy renewables clean", /\bsolar\b|\bwind (?:farm|power|energy|turbine)s?\b|\brenewables?\b|\bclean energy\b/i],
  ["stock market stocks markets", /\b(?:stock markets?|stocks|Dow|Nasdaq|S&P 500|Wall Street|Sensex|Nifty|FTSE)\b/], ["central bank interest rates", /\binterest rates?\b|\brate (?:cut|hike)s?\b|\bECB\b|\bBank of England\b|\bcentral bank\b/i], ["semiconductor semiconductors chip chips", /\bsemiconductors?\b|\bchip(?:s|makers?)?\b|\bTSMC\b/i],
  ["cybersecurity cyber security hacking", /\bcyber\w*|\bhack(?:ers?|ed|ing)?\b|\bransomware\b|\bdata breach\b|\bmalware\b/i], ["football soccer", /\bsoccer\b|\bPremier League\b|\bLa Liga\b|\bChampions League\b|\bFIFA\b/i], ["oil prices crude", /\bcrude\b|\boil prices?\b|\bOPEC\b|\bBrent\b/], ["elections election vote", /\belections?\b|\bballots?\b|\bvoters?\b/i],
  ["health healthcare medicine", /\bhospitals?\b|\bvaccines?\b|\bdisease\b|\bFDA\b|\bdoctors\b/i], ["russia ukraine war", /\bUkrain\w+.*\bRussia\w*|\bRussia\w*.*\bUkrain\w+|\bZelensky+\b|\bKyiv\b/], ["middle east", /\bIsrael\w*|\bGaza\b|\bLebanon\b|\bSyria\b|\bIran\w*|\bHamas\b|\bHezbollah\b/], ["nigeria nigerian", /\bNigeria\w*|\bTinubu\b|\bLagos\b|\bAbuja\b/],
];
const COMMON = new Set("the a an of in on for to and or with by at from as is are was were be been has have had will would after before over under into out up down off about more new says said say amid his her their its it he she they you your our we how why what when who which this that these than not no can could may us uk year years day days week first two three one man woman people".split(" "));

export const wordsOf = (title) => [...new Set(title.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['’]s\b/g, "").replace(/[^a-z0-9]+/g, " ").split(" ").filter((word) => word.length > 2 && !COMMON.has(word)))];
const tidy = (text) => text.replace(/&amp;/g, "&").replace(/&#0?39;|&rsquo;|&lsquo;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/&#?\w+;/g, " ").replace(/[|\\`\u0000-\u001f<>]+/g, (mark) => (mark === "|" ? " | " : " ")).replace(/\s*[\u2013-\u2015]\s*/g, " - ").replace(/\s+/g, " ").trim();
const bare = (title) => { const cut = title.replace(/\s+(?:\||-|::)\s+[^|]{2,40}$|-\s*\w+\.com$/, ""); return cut.length > 25 ? cut : title; };

const tagsOf = (title) => TAGS.filter(([, shape]) => shape.test(title)).map(([tag]) => tag).join(" ");

async function read(time) {
  const stamp = new Date(time).toISOString().replace(/[-:T]/g, "").slice(0, 12);
  const response = await fetch(`${HOST}${stamp}00.gal.json.gz`, { headers: { "user-agent": "telegraph-miners/0.1" }, signal: AbortSignal.timeout(30_000) }).catch(() => null);
  if (response?.status !== 200) { await response?.body?.cancel(); return []; }
  const rows = [];
  for (const line of gunzipSync(Buffer.from(await response.arrayBuffer())).toString().split("\n")) {
    if (!/"lang":\s*"en"/.test(line)) continue;
    let one;
    try { one = JSON.parse(line); } catch { continue; }
    const outlet = one.domain.replace(/^www\./, "");
    if (!OUTLETS[outlet] || !/^https?:\/\/[^\s|]+$/.test(one.url) || one.url.length > 260 || PAGES.test(one.url)) continue;
    const title = bare(tidy(one.title ?? ""));
    if (title.length < 25 || title.length > 180 || title.includes("\ufffd") || JUNK.test(title)) continue;
    rows.push({ at: Date.parse(one.date), outlet, title, url: one.url, words: wordsOf(title), tags: tagsOf(title) });
  }
  return rows;
}

// How many other outlets ran the same story within a day and a half, judged by shared uncommon words.
function weigh(rows) {
  const index = new Map();
  rows.forEach((row, i) => { for (const word of row.words) (index.get(word) ?? index.set(word, []).get(word)).push(i); });
  for (const [i, row] of rows.entries()) {
    const shared = new Map();
    for (const word of row.words) {
      const list = index.get(word);
      if (list.length > rows.length / 60) continue;
      const weight = Math.log(rows.length / list.length);
      for (const j of list) if (j !== i && Math.abs(rows[j].at - row.at) < 36 * 60 * MINUTE) shared.set(j, (shared.get(j) ?? 0) + weight);
    }
    const others = new Set();
    for (const [j, weight] of shared) if (weight > 17 && rows[j].outlet !== row.outlet) others.add(rows[j].outlet);
    row.heat = others.size;
  }
}

export async function build(now = Date.now()) {
  const times = [];
  const start = Math.floor(now / MINUTE) * MINUTE;
  for (let back = 4; back < DAYS * 1440; back += 1) if (new Date(start - back * MINUTE).getUTCMinutes() % 15 < 5) times.push(start - back * MINUTE);
  const seen = new Map();
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (times.length) for (const row of await read(times.shift())) {
      const key = row.words.slice(0, 9).join(" ");
      const had = seen.get(key);
      if (!had || OUTLETS[row.outlet][1] > OUTLETS[had.outlet][1] || (OUTLETS[row.outlet][1] === OUTLETS[had.outlet][1] && row.at < had.at)) seen.set(key, row);
    }
  }));
  const rows = [...seen.values()];
  weigh(rows);
  const worth = (row) => OUTLETS[row.outlet][1] * 2 + Math.log2(1 + row.heat) * 2 - ((now - row.at) / 86_400_000) * 0.35;
  const kept = rows.sort((a, b) => worth(b) - worth(a)).slice(0, MOST).sort((a, b) => b.at - a.at);
  const names = Object.keys(OUTLETS);
  const base = Math.floor(now / MINUTE);
  const titles = kept.map(({ title, tags }) => `${title.replaceAll(" | ", ", ").replaceAll("|", ",")}|${tags}`).join("\n");
  const facts = kept.map(({ at, outlet, url, heat }) => [(base - Math.floor(at / MINUTE)).toString(36), names.indexOf(outlet).toString(36), heat.toString(36), url.replace(/^https?:\/\/(?:www\.)?/, "").replace(outlet, "")].join("|")).join("\n");
  return { base, titles, facts, count: kept.length, read: rows.length };
}

if (import.meta.main ?? process.argv[1] === new URL(import.meta.url).pathname) {
  const { base, titles, facts, count, read: found } = await build();
  if (count < 5000) throw new Error(`only ${count} headlines were read`);
  writeFileSync(new URL("../miners/news/recent.js", import.meta.url), `export const BASE = ${base};\nexport const TITLES = ${JSON.stringify(titles)};\nexport const FACTS = ${JSON.stringify(facts)};\n`);
  console.log(`${count} headlines kept of ${found}, ${((titles.length + facts.length) / 1e6).toFixed(1)} MB`);
}
