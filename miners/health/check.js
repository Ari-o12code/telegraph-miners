import { badInput } from "../../lib/errors.js";
import { lookFromOutside } from "../../lib/outside.js";
import { findTarget, probe, refusal, resolves, statusText, wordsOnly } from "../../lib/probe.js";
import { pageFor, pageNamed, readPage } from "../../lib/statuspages.js";
import { judgeFigures } from "./figures.js";

// Addresses that answer without a key, or refuse politely, for well-known APIs.
const DOORS = {
  GitHub: "https://api.github.com/", OpenAI: "https://api.openai.com/v1/models", Anthropic: "https://api.anthropic.com/v1/models", Stripe: "https://api.stripe.com/v1/charges", Cloudflare: "https://api.cloudflare.com/client/v4/ips",
  Discord: "https://discord.com/api/v10/gateway", npm: "https://registry.npmjs.org/-/ping", Coinbase: "https://api.coinbase.com/v2/time", Kraken: "https://api.kraken.com/0/public/SystemStatus", Twilio: "https://api.twilio.com/2010-04-01", Solana: "https://api.mainnet-beta.solana.com/health",
  Notion: "https://api.notion.com/v1/users", Figma: "https://api.figma.com/v1/me", DigitalOcean: "https://api.digitalocean.com/v2/account", Groq: "https://api.groq.com/openai/v1/models", "Mistral AI": "https://api.mistral.ai/v1/models", Vercel: "https://api.vercel.com/v2/user", Spotify: "https://api.spotify.com/v1/me", "Python and PyPI": "https://pypi.org/pypi/pip/json",
};
const OTHERS = [
  [/\bcoin ?gecko\b/i, "CoinGecko", "https://api.coingecko.com/api/v3/ping"], [/\bbinance\b/i, "Binance", "https://data-api.binance.vision/api/v3/ping"], [/\bopen-?meteo\b/i, "Open-Meteo", "https://api.open-meteo.com/v1/forecast?latitude=0&longitude=0&current=temperature_2m"],
  [/\bgoogle maps\b/i, "Google Maps", "https://maps.googleapis.com/maps/api/geocode/json"], [/\bgemini\b/i, "Gemini", "https://generativelanguage.googleapis.com/v1beta/models"], [/\bpaypal\b/i, "PayPal", "https://api-m.paypal.com/v1/oauth2/token"], [/\bslack\b/i, "Slack", "https://slack.com/api/api.test"], [/\btelegram\b/i, "Telegram", "https://api.telegram.org/"],
  [/\bhugging ?face\b/i, "Hugging Face", "https://huggingface.co/api/models?limit=1"], [/\bwikipedia|wikimedia\b/i, "Wikipedia", "https://en.wikipedia.org/w/api.php?action=query&meta=siteinfo&format=json"], [/\betherscan\b/i, "Etherscan", "https://api.etherscan.io/v2/api"], [/\bgitlab\b/i, "GitLab", "https://gitlab.com/api/v4/version"], [/\bnasa\b/i, "NASA", "https://images-api.nasa.gov/search?q=moon&page_size=1"],
  [/\bopen ?weather(?:map)?\b/i, "OpenWeather", "https://api.openweathermap.org/data/2.5/weather"], [/\bpaystack\b/i, "Paystack", "https://api.paystack.co/bank"], [/\bflutterwave\b/i, "Flutterwave", "https://api.flutterwave.com/v3/banks/NG"], [/\bpok[eé] ?api\b/i, "PokéAPI", "https://pokeapi.co/api/v2/pokemon/1"], [/\bdefi ?llama\b/i, "DefiLlama", "https://api.llama.fi/protocols"],
];
const BAD = /\b(?:down|unhealthy|failing|broken|offline|outages?|degraded|not (?:working|responding)|errors?|slow|problems?|issues?|incidents?)\b/i;
const GOOD = /\b(?:up|healthy|online|working|operational|available|responding|reachable|alive|ok(?:ay)?|fine|live)\b/i;
const ASKS = /^\W*(?:is|are|does|do|did|can|has|have|should)\b|[.!?,:]\s*(?:is|are|does|do|has)\b/i;

export function opening(asked, healthy) {
  const question = wordsOnly(asked);
  if (!ASKS.test(question)) return "";
  const [bad, good] = [BAD.test(question), GOOD.test(question)];
  if (bad === good) return "";
  return good === healthy ? "Yes, " : "No, ";
}

const clock = (now) => `${new Date(now).toISOString().slice(0, 16).replace("T", " ")} UTC`;

// What the owner's status page says about its API, or about the whole service when it has no such part.
function ownWord(report) {
  if (!report) return { line: "", trouble: null };
  const apis = report.parts.filter(({ name }) => /\bapis?\b/i.test(name));
  const bad = apis.filter(({ state }) => ["degraded", "partly down", "down"].includes(state));
  const open = report.incidents.map(({ title }) => `"${title}"`).slice(0, 2);
  const incidents = open.length ? ` Open incidents: ${open.join(" and ")}.` : " It lists no open incident.";
  if (apis.length) return { trouble: bad.some(({ state }) => state === "down") ? "down" : bad.length ? "degraded" : null, line: ` ${report.name}'s status page shows ${bad.length ? `${bad.slice(0, 3).map(({ name, state }) => `${name} as ${state}`).join(" and ")}` : `its API as operational`}.${incidents}` };
  return { trouble: report.indicator === "critical" ? "down" : report.indicator === "major" ? "degraded" : null, line: ` ${report.name}'s status page says "${report.says}".${incidents}` };
}

export async function checkHealth({ api, question = "" }, now = Date.now()) {
  const text = question.includes(api) ? question : `${question}\n${api}`.trim();
  let url = findTarget(api) ?? findTarget(question);
  const figures = judgeFigures(text.replace(/https?:\/\/\S+/g, " "));
  if (figures && (!url || /\b(?:if|suppose|given|returned|logs?|metrics?|monitor\w*|of the last|per cent|%)\b/i.test(text))) {
    const { facts, ...rest } = figures;
    const verdict = { healthy: "it looks healthy", degraded: "it is degraded", down: "it is down" }[rest.status];
    const lead = opening(question || api, rest.healthy);
    return { api: url?.hostname ?? null, ...rest, valid_json: null, checked_at: null, answer: `${lead || ""}${lead ? verdict : verdict.replace(/^i/, "I")}, going by the figures given. ${facts}` };
  }
  const page = url ? pageFor(url.hostname) : pageNamed(api) ?? pageNamed(question);
  let name = url ? url.hostname + (url.pathname === "/" ? "" : url.pathname) : page ? `The ${page.name} API` : null;
  if (!url && page) url = new URL(DOORS[page.name] ?? `https://api.${page.hosts[0]}/`);
  if (!url) {
    const other = OTHERS.find(([pattern]) => pattern.test(text));
    if (other) [name, url] = [`The ${other[1]} API`, new URL(other[2])];
  }
  if (!url) throw badInput("Name the API or send its address, such as https://api.github.com.");
  const barred = refusal(url);
  if (barred) throw badInput(barred);
  const [seen, exists, report] = await Promise.all([probe(url, "application/json, */*;q=0.5"), resolves(url.hostname), page ? readPage(page).catch(() => null) : null]);
  const quiet = seen.status === 0 || seen.status >= 500;
  // A refusal here can be about Cloudflare's shared addresses, so ask from elsewhere too.
  const outside = (quiet && exists !== false) || seen.status === 429 ? (await lookFromOutside("http", url.href))?.filter(({ ok }) => ok) ?? [] : [];
  const guessed = exists === false && page && !findTarget(text);
  const code = outside[0]?.status ?? (seen.status || null);
  const ms = outside[0]?.ms ?? seen.ms;
  const own = ownWord(report);
  let status = guessed ? "healthy" : quiet && !outside.length ? "down" : ms > 5000 ? "degraded" : "healthy";
  if (own.trouble === "down" || (own.trouble === "degraded" && status === "healthy")) status = own.trouble;
  const healthy = status === "healthy";
  const meaning = code === 401 || code === 403 ? ", which means it runs and wants a key" : code === 404 ? ", so the server runs but has nothing at that path" : code === 405 || code === 400 || code === 422 ? ", which means it runs and wants a different call" : code === 429 ? ", which means it runs and is limiting how often this check may call" : "";
  const seenLine = guessed ? "" : quiet && !outside.length
    ? ` ${exists === false ? "Its name doesn't exist in DNS" : seen.status === 0 ? (seen.error === "timeout" ? "It gave no answer in time, twice" : "The connection failed, twice") : `It answers with ${statusText(seen.status)}`}, at ${clock(now)}.`
    : ` It answered ${statusText(code)} in ${ms} ms at ${clock(now)}${meaning}.${seen.json && code < 300 ? " The body is valid JSON." : code === 200 && /html/.test(seen.type) ? " The body is a web page, not JSON." : ""}`;
  return {
    api: url.hostname, healthy, status, status_code: guessed ? null : code, latency_ms: guessed ? null : ms, valid_json: guessed || quiet ? null : seen.json, error_rate_pct: null, content_type: seen.type || null,
    status_page: report?.says ?? null, incidents: report?.incidents.map(({ title }) => title) ?? null, checked_at: new Date(now).toISOString(),
    answer: `${opening(question || api, healthy)}${name.replace(/^The /, opening(question || api, healthy) ? "the " : "The ")} is ${healthy ? "healthy" : status}.${seenLine}${own.line}`,
  };
}
