import { badInput } from "../../lib/errors.js";
import { lookFromOutside } from "../../lib/outside.js";
import { findTarget, probe, refusal, resolves, statusText, wordsOnly } from "../../lib/probe.js";
import { pageFor, pageNamed, readPage } from "../../lib/statuspages.js";
import { judgeFigures } from "./figures.js";
import { judgeWords } from "./words.js";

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
const GOOD = /\b(?:up|healthy|online|working|operational|available|responding|reachable|alive|ok(?:ay)?|fine|live|ready|stable|reliable|safe|usable|rely|depend|trust|(?:keep )?us(?:e|ing) \S+|call it)\b/i;
const ASKS = /^\W*(?:is|are|does|do|did|can|has|have|should)\b|\b(?:if|whether) (?:it|i|we|this|that|the)\b|[.!?,:]\s*(?:is|are|does|do|has|can|should)\b/i;

export function opening(asked, healthy) {
  const question = wordsOnly(asked);
  if (!ASKS.test(question)) return "";
  const [bad, good] = [BAD.test(question), GOOD.test(question)];
  if (bad === good) return "";
  return good === healthy ? "Yes, " : "No, ";
}

// The one figure that a question asks for, to say before anything else.
export function wanted(asked, { code, ms, json }) {
  const question = wordsOnly(asked);
  const ask = (field) => new RegExp(`\\b(?:what(?:'s| is| are)?|which|give|tell me|return|report|find|check)\\b[^.?!]{0,40}\\b(?:${field})\\b`, "i").test(question);
  if (/\b(?:healthy|up|down|working|operational)\b/i.test(question)) return "";
  const wants = [ask("status codes?|http codes?|response codes?|http status|status_code"), ask("latency|response times?|latency_ms") || /\bhow (?:fast|quick(?:ly)?|slow|long)\b/i.test(question), /\bvalid json\b|\b(?:return|send|give)s? json\b/i.test(question)];
  return [wants[0] && code ? `${statusText(code)}.` : "", wants[1] && ms !== null && ms !== undefined ? `${ms} ms.` : "", wants[2] && json !== null ? `${json ? "Yes, it returns valid JSON" : "No, it does not return valid JSON"}.` : ""].filter(Boolean).join(" ");
}

// What to do about it, for a caller who has to decide.
const ACTION = { down: " Hold calls to it, or use a fallback, until a check passes.", degraded: " Keep calls short, retry with a pause, and check it again soon.", healthy: "" };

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
  const plain = text.replace(/https?:\/\/\S+/g, " ");
  const page = url ? pageFor(url.hostname) : pageNamed(api) ?? pageNamed(question);
  const other = url || page ? null : OTHERS.find(([pattern]) => pattern.test(text));
  const barred = url && refusal(url);
  const told = /\b(?:if|suppose|given|returned|logs?|metrics?|monitor\w*|of the last|per cent)\b|%/i.test(text);
  const reported = told || /\b(?:results?|output)\b|->|=>|→/i.test(text);
  const counted = judgeFigures(plain);
  const figures = counted && (!url || barred || told) ? counted : (url && !barred) || page || other ? (reported ? judgeWords(plain) : null) : judgeWords(plain);
  if (figures) {
    const { facts, ...rest } = figures;
    const verdict = { healthy: "it looks healthy", degraded: "it is degraded", down: "it is down" }[rest.status];
    const lead = opening(question || api, rest.healthy);
    return { api: url?.hostname ?? null, ...rest, valid_json: null, checked_at: null, answer: `${lead || ""}${lead ? verdict : verdict.replace(/^i/, "I")}, going by the ${figures === counted ? "figures" : "result"} given. ${facts}${ACTION[rest.status]}` };
  }
  let name = url ? url.hostname + (url.pathname === "/" ? "" : url.pathname) : page ? `The ${page.name} API` : null;
  if (!url && page) url = new URL(DOORS[page.name] ?? `https://api.${page.hosts[0]}/`);
  if (!url && other) [name, url] = [`The ${other[1]} API`, new URL(other[2])];
  if (!url) throw badInput("Name the API or send its address, such as https://api.github.com.");
  const refused = refusal(url);
  if (refused && (!/^https?:$/.test(url.protocol) || url.username || url.password)) throw badInput(refused);
  if (refused) {
    const inside = !/^[\d.]+$|^\[/.test(url.hostname) && (!url.port || ["80", "443", "8080", "8443"].includes(url.port));
    return {
      api: url.hostname, healthy: null, status: "unknown", status_code: null, latency_ms: null, valid_json: null, error_rate_pct: null, content_type: null, status_page: null, incidents: null, checked_at: new Date(now).toISOString(),
      answer: `It can't be confirmed as healthy. ${inside ? `${url.hostname} is not a public name, so nothing outside its own network can show that it works` : `This check can't call ${url.host}, because it reads public names on the usual web ports only`}. Don't count it as healthy until a check ${inside ? "from inside that network" : "that can reach it"} gets HTTP 200, and keep traffic away from it if that check fails.`,
    };
  }
  const [seen, exists, report] = await Promise.all([probe(url, "application/json, */*;q=0.5"), resolves(url.hostname), page ? readPage(page).catch(() => null) : null]);
  const quiet = seen.status === 0 || seen.status >= 500;
  // Outside probes accept any certificate, so they can't clear a bad one.
  const untrusted = seen.badCertificate || seen.status === 525 || seen.status === 526;
  // A refusal here can be about Cloudflare's shared addresses, so ask from elsewhere too.
  const outside = (quiet && !untrusted && exists !== false) || [403, 429].includes(seen.status) ? (await lookFromOutside("http", url.href))?.filter(({ ok }) => ok) ?? [] : [];
  const guessed = exists === false && page && !findTarget(text);
  const code = outside[0]?.status ?? (seen.status || null);
  const ms = outside[0]?.ms ?? seen.ms;
  const own = ownWord(report);
  let status = guessed ? "healthy" : quiet && !outside.length ? "down" : ms > 5000 ? "degraded" : "healthy";
  if (own.trouble === "down" || (own.trouble === "degraded" && status === "healthy")) status = own.trouble;
  const healthy = status === "healthy";
  const meaning = code === 401 ? ", which means it runs and wants a key" : code === 403 ? ", which means it runs but doesn't let this caller in without the right key" : code === 404 ? ", so the server runs but has nothing at that path" : code === 405 || code === 400 || code === 422 ? ", which means it runs and wants a different call" : code === 429 ? ", which means it runs and is limiting how often this check may call" : "";
  const seenLine = guessed ? "" : quiet && !outside.length
    ? ` ${exists === false ? "Its name doesn't exist in DNS" : untrusted ? "Its TLS certificate can't be trusted, so normal clients refuse the connection" : seen.status === 0 ? (seen.error === "timeout" ? "It gave no answer in time, twice" : "The connection failed, twice") : `It answers with ${statusText(seen.status)}`}, at ${clock(now)}.`
    : ` It answered ${statusText(code)} in ${ms} ms at ${clock(now)}${meaning}.${seen.json && code < 300 ? " The body is valid JSON." : code === 200 && /html/.test(seen.type) ? " The body is a web page, not JSON." : ""}`;
  const first = guessed ? "" : wanted(question || api, { code: untrusted ? null : code, ms: quiet && !outside.length ? null : ms, json: quiet ? null : seen.json });
  const lead = first ? "" : opening(question || api, healthy);
  return {
    api: url.hostname, healthy, status, status_code: guessed || untrusted ? null : code, latency_ms: guessed ? null : ms, valid_json: guessed || quiet ? null : seen.json, error_rate_pct: null, content_type: seen.type || null,
    status_page: report?.says ?? null, incidents: report?.incidents.map(({ title }) => title) ?? null, checked_at: new Date(now).toISOString(),
    answer: `${first ? `${first} ` : ""}${lead}${name.replace(/^The /, lead ? "the " : "The ")} is ${healthy ? "healthy" : status}.${seenLine}${own.line}${ACTION[status]}`,
  };
}
