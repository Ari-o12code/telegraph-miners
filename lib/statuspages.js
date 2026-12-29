import { plain as lower } from "./countries.js";

const plain = (text) => lower(text).replace(/[^a-z0-9]+/g, " ").trim();

// Public status pages that answer in Atlassian Statuspage's format, with the hosts each one speaks for.
const ROWS = `
GitHub|www.githubstatus.com|github.com githubusercontent.com github.io
OpenAI|status.openai.com|openai.com chatgpt.com|chatgpt gpt
Anthropic|status.claude.com|anthropic.com claude.ai claude.com|claude
Cloudflare|www.cloudflarestatus.com|cloudflare.com workers.dev pages.dev cloudflare-dns.com
Stripe|www.stripestatus.com|stripe.com
Twilio|status.twilio.com|twilio.com
SendGrid|status.sendgrid.com|sendgrid.com sendgrid.net
Discord|discordstatus.com|discord.com discord.gg discordapp.com
Reddit|www.redditstatus.com|reddit.com redd.it
npm|status.npmjs.org|npmjs.org npmjs.com
Vercel|www.vercel-status.com|vercel.com vercel.app
Netlify|www.netlifystatus.com|netlify.com netlify.app
DigitalOcean|status.digitalocean.com|digitalocean.com
Dropbox|status.dropbox.com|dropbox.com dropboxapi.com
Zoom|www.zoomstatus.com|zoom.us zoom.com
Atlassian|status.atlassian.com|atlassian.com atlassian.net|jira confluence
Bitbucket|bitbucket.status.atlassian.com|bitbucket.org
Coinbase|status.coinbase.com|coinbase.com
Kraken|status.kraken.com|kraken.com
Notion|www.notion-status.com|notion.so notion.com
Figma|status.figma.com|figma.com
Shopify|www.shopifystatus.com|shopify.com myshopify.com
Supabase|status.supabase.com|supabase.com supabase.co
MongoDB|status.mongodb.com|mongodb.com|mongodb atlas
Plaid|status.plaid.com|plaid.com
Square|www.issquareup.com|squareup.com
Linear|linearstatus.com|linear.app
HashiCorp|status.hashicorp.com|hashicorp.com terraform.io|terraform
Python and PyPI|status.python.org|pypi.org python.org pythonhosted.org|pypi
Docker|www.dockerstatus.com|docker.com docker.io|docker hub
CircleCI|status.circleci.com|circleci.com
Infura|status.infura.io|infura.io
Alchemy|status.alchemy.com|alchemy.com
OpenSea|status.opensea.io|opensea.io
ElevenLabs|status.elevenlabs.io|elevenlabs.io
Cohere|status.cohere.com|cohere.com cohere.ai
Groq|groqstatus.com|groq.com
Mistral AI|status.mistral.ai|mistral.ai|mistral
Perplexity|status.perplexity.com|perplexity.ai
HubSpot|status.hubspot.com|hubspot.com hubapi.com
Twitch|status.twitch.com|twitch.tv
Sentry|status.sentry.io|sentry.io
Render|status.render.com|render.com onrender.com
Fly.io|status.flyio.net|fly.io fly.dev
Mapbox|status.mapbox.com|mapbox.com
Airtable|status.airtable.com|airtable.com
Asana|status.asana.com|asana.com
Wise|status.wise.com|wise.com transferwise.com
Mailgun|status.mailgun.com|mailgun.com mailgun.net
Spotify|spotify.statuspage.io|spotify.com
New Relic|status.newrelic.com|newrelic.com
Solana|status.solana.com|solana.com
`;
export const PAGES = ROWS.trim().split("\n").map((row) => {
  const [name, page, hosts, words = ""] = row.split("|");
  return { name, page, hosts: hosts.split(" "), words: [plain(name), ...words.split(" ").filter(Boolean), ...hosts.split(" ").map(plain)] };
});

export const pageFor = (host) => PAGES.find(({ hosts }) => hosts.some((own) => host === own || host.endsWith(`.${own}`))) ?? null;

// Names that are also plain words count only with a capital letter.
const COMMON = new Set(["linear", "render", "square", "notion", "wise", "plaid", "alchemy", "zoom", "reddit", "discord", "asana"]);
export function pageNamed(text) {
  const flat = ` ${plain(text)} `;
  return PAGES.filter(({ name, words }) => words.some((word) => flat.includes(` ${word} `)) && (!COMMON.has(plain(name)) || text.includes(name) || flat.trim() === plain(name)))
    .sort((a, b) => b.name.length - a.name.length)[0] ?? null;
}

const LOOK = { operational: "operational", degraded_performance: "degraded", partial_outage: "partly down", major_outage: "down", under_maintenance: "in maintenance" };

// What a company says about itself right now.
export async function readPage({ name, page }) {
  const response = await fetch(`https://${page}/api/v2/summary.json`, { headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; uptime-check/1.0)" }, signal: AbortSignal.timeout(8000), redirect: "manual" });
  if (response.status !== 200) throw new Error(`status ${response.status}`);
  const text = await response.text();
  if (text.length > 3_000_000) throw new Error("too large");
  const { status, components = [], incidents = [] } = JSON.parse(text);
  if (typeof status?.indicator !== "string") throw new Error("unreadable");
  const tidy = (value) => String(value ?? "").replace(/[\u0000-\u001f<>]+/g, " ").trim().slice(0, 120);
  const listed = components.filter(({ group }) => !group).map((part) => ({ name: tidy(part.name), state: LOOK[part.status] ?? "unknown" }));
  return {
    name, page, indicator: status.indicator, says: tidy(status.description), parts: listed,
    troubled: listed.filter(({ state }) => !["operational", "unknown", "in maintenance"].includes(state)).slice(0, 6),
    incidents: (incidents ?? []).filter(({ status: state }) => !["resolved", "postmortem"].includes(state)).map(({ name: title, impact, created_at }) => ({ title: tidy(title), impact: tidy(impact), since: tidy(created_at).slice(0, 10) })).slice(0, 5),
  };
}
