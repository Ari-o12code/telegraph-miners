import { badInput } from "../../lib/errors.js";
import { addDays } from "../../lib/dates.js";
import { lengths, sayLength } from "../../lib/duration.js";
import { readPeriod } from "../../lib/period.js";
import { PAGES } from "../../lib/statuspages.js";
import { percent } from "../uptime/sums.js";
import { slaAdvice } from "./advice.js";
import { covered, fromAmazon, fromArchive, fromGoogle, fromSlack, fromStatuspage } from "./history.js";
import { reported } from "./known.js";
import { creditFor, figures, fromFigures, leadFor, stepsIn } from "./sums.js";
import { VENDORS } from "./vendors.js";

const flat = (text) => ` ${text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9+]+/g, " ").trim()} `;
// Status pages beside the ones in lib, for vendors with a published commitment.
const MORE = Object.fromEntries("Box|status.box.com BrowserStack|status.browserstack.com Chargebee|status.chargebee.com ClickUp|status.clickup.com Confluent|status.confluent.cloud Contentful|status.contentful.com Duo_Security|status.duo.com Elastic|status.elastic.co GoCardless|status.gocardless.com Grafana_Labs|status.grafana.com Gusto|status.gusto.com JFrog|status.jfrog.io JumpCloud|status.jumpcloud.com Klaviyo|status.klaviyo.com LaunchDarkly|status.launchdarkly.com Akamai_Connected_Cloud|status.linode.com Akamai|www.akamaistatus.com Miro|status.miro.com Monday.com|status.monday.com Pinecone|status.pinecone.io Postman|status.postman.com Retool|status.retool.com Rippling|status.rippling.com Segment|status.segment.com Smartsheet|status.smartsheet.com Snowflake|status.snowflake.com Squarespace|status.squarespace.com SurveyMonkey|status.surveymonkey.com Tailscale|status.tailscale.com Temporal_Cloud|status.temporal.io Typeform|status.typeform.com Vimeo|status.vimeo.com Wasabi|status.wasabi.com Webflow|status.webflow.com Xero|status.xero.com Zapier|status.zapier.com ZoomInfo|status.zoominfo.com Calendly|www.calendlystatus.com Mixpanel|www.mixpanelstatus.com PlanetScale|www.planetscalestatus.com".split(" ").map((one) => one.replaceAll("_", " ").split("|")));
const pageOf = (name) => MORE[name] ?? PAGES.find((one) => flat(one.name) === flat(name) || flat(name).startsWith(flat(one.name)))?.page ?? null;

const ALIASES = { AWS: ["amazon web services", "aws", "amazon ec2", "amazon s3"], GCP: ["gcp", "google cloud", "google cloud platform"], Azure: ["azure", "microsoft azure"], "Microsoft 365": ["microsoft 365", "office 365", "m365", "microsoft teams", "exchange online", "sharepoint online"], "Google Workspace": ["google workspace", "gmail", "google drive", "google meet", "google calendar", "g suite"], "MongoDB Atlas": ["mongodb", "mongodb atlas"], "Akamai Connected Cloud": ["linode", "akamai connected cloud", "akamai cloud"], OCI: ["oci", "oracle cloud"], Confluent: ["confluent", "confluent cloud"], Elastic: ["elastic cloud", "elasticsearch service"], "Redis Cloud": ["redis cloud"], Anthropic: ["anthropic", "claude api", "claude"], OpenAI: ["openai", "chatgpt"], "Temporal Cloud": ["temporal cloud"], Bitbucket: ["bitbucket"], Atlassian: ["atlassian", "jira", "confluence"], "Microsoft Power BI": ["power bi"], Twilio: ["twilio"] };
// Vendor names that are also plain words count only when written as a name.
const WORDS = new Set(["front", "linear", "mode", "remote", "render", "square", "segment", "box", "split", "neon", "heap", "lever", "lattice", "loom", "mux", "kong", "nice", "ramp", "runway", "sanity", "semrush", "wise", "wave", "writer", "outreach", "gong", "greenhouse", "recurly", "sentry", "notion", "zoom", "slack", "bill", "domo", "harness", "elastic", "adobe", "looker", "metabase", "prefect", "microsoft", "sap", "coda", "census", "plaid", "personio", "retool", "railway", "statsig", "postmark"]);
const names = VENDORS.flatMap((vendor) => [...new Set([flat(vendor.name), ...(ALIASES[vendor.name] ?? []).map(flat)])].map((name) => ({ name, vendor }))).sort((a, b) => b.name.length - a.name.length);
const BIG = ["AWS", "Azure", "GCP", "Microsoft 365", "Google Workspace", "GitHub", "Atlassian"];
const short = (name) => flat(name.replace(/^(?:Amazon|AWS|Azure|Google|Microsoft|Cloud|GitHub)\s+/i, "").replace(/\s*\(.*\)$/, ""));
// Service names that say which cloud they belong to without its name.
const KNOWN = new Set("ec2 s3 lambda rds dynamodb cloudfront route 53|eks sqs sns aurora api gateway|fargate redshift bedrock|bigquery compute engine|cloud run|cloud sql|spanner|kubernetes engine|firestore|cloud storage|cosmos db|entra id|github actions".split("|").flatMap((one) => (/^(?:ec2|eks|fargate)/.test(one) ? one.replace("route 53", "route_53").replace("api gateway", "api_gateway").split(" ").map((word) => word.replace("_", " ")) : [one])).map((one) => ` ${one} `));

function vendorIn(text) {
  const words = flat(text);
  const hit = names.find(({ name, vendor }) => words.includes(name) && (!WORDS.has(name.trim()) || text.includes(vendor.name)));
  if (hit) return hit.vendor;
  return VENDORS.filter(({ name }) => BIG.includes(name)).find(({ services }) => services.some(([service]) => [short(service), flat(service)].some((one) => KNOWN.has(one) && words.includes(one)))) ?? null;
}
// A service with a public status page and no commitment that I have on file.
function pageOnly(text) {
  const words = flat(text);
  const name = [...Object.keys(MORE), ...Object.keys(ATLASSIAN), ...PAGES.map((one) => one.name)].filter((one) => words.includes(flat(one)) && text.includes(one)).sort((a, b) => b.length - a.length)[0];
  return name ? { name, uptime: null, tiers: [], services: [], days: null, plan: null } : null;
}
function serviceIn(vendor, text) {
  const words = flat(text);
  const found = [...vendor.services].map((one) => ({ one, at: [flat(one[0]), short(one[0])].find((name) => name.trim().length > 1 && name !== flat(vendor.name) && words.includes(name)) })).filter(({ at }) => at).sort((a, b) => b.at.length - a.at.length)[0];
  if (found) return found.one;
  const known = { AWS: [[/\bvirtual (?:machine|server)|\binstances?\b/i, "Amazon EC2"], [/\bobject storage\b|\bbuckets?\b/i, "Amazon S3"]], GCP: [[/\bgce\b|\bvm\b|\binstances?\b/i, "Compute Engine"], [/\bgke\b/i, "Google Kubernetes Engine"], [/\bgcs\b/i, "Cloud Storage"]], Azure: [[/\bvms?\b|\bvirtual machines?\b/i, "Azure Virtual Machines"], [/\baks\b/i, "Azure Kubernetes Service"]] }[vendor.name];
  const name = known?.find(([pattern]) => pattern.test(text))?.[1];
  return name ? vendor.services.find(([one]) => one === name) ?? null : null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso) => `${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
// SLAs run by calendar month, quarter and year, so "last month" is the last whole one.
function lastWhole(text, today) {
  const unit = text.match(/\b(?:last|previous|prior|past)\s+(?:calendar\s+|full\s+)?(month|quarter|year)\b/i)?.[1].toLowerCase();
  if (!unit) return null;
  const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const size = { month: 1, quarter: 3, year: 12 }[unit];
  const first = Math.floor((month - 1) / size) * size;
  const iso = (at) => new Date(Date.UTC(year, at, 1)).toISOString().slice(0, 10);
  return [iso(first - size), addDays(iso(first), -1)];
}
const span = ([from, to]) => (from === to ? day(from) : `${day(from)} to ${day(to)}`);
const STOP = new Set(["the", "api", "service", "services", "cloud", "amazon", "aws", "azure", "google", "for", "and"]);
const wordsOf = (name) => flat(name).trim().split(" ").filter((word) => word.length > 1 && !STOP.has(word));

// Atlassian keeps one status page for each product.
const ATLASSIAN = { Jira: "jira-software", Confluence: "confluence", "Jira Service Management": "jira-service-management", Bitbucket: "bitbucket", Trello: "trello" };
async function record(vendor, service, now, from, to) {
  if (vendor.name === "AWS") return fromAmazon(now);
  if (vendor.name === "Slack") return fromSlack(now);
  if (vendor.name === "GCP" || vendor.name === "Google Workspace") return fromGoogle(vendor.name, now);
  const product = vendor.name === "Atlassian" ? Object.keys(ATLASSIAN).sort((a, b) => b.length - a.length).find((one) => (service ?? "Jira").startsWith(one)) : ATLASSIAN[vendor.name] ? vendor.name : null;
  const page = product ? `${ATLASSIAN[product]}.status.atlassian.com` : pageOf(vendor.name);
  if (!page) return null;
  const recent = await fromStatuspage(page, now);
  if (!recent.oldest || recent.oldest <= from) return recent;
  return (await fromArchive(page, from, to, now).catch(() => null)) ?? recent;
}

// What the vendor's status page adds up to for the named part, or for its worst part.
function measure(history, { service, vendor, text, from, to }) {
  const region = text.match(/\b(?:us|eu|ap|sa|ca|me|af|il)-(?:gov-)?(?:north|south|east|west|central)(?:east|west)?-?\d\b/i)?.[0].toLowerCase() ?? null;
  const own = service && wordsOf(service).length ? wordsOf(service) : flat(text).trim().split(" ").filter((word) => word.length > 3 && !STOP.has(word) && !flat(vendor.name).includes(word));
  const needed = service ? wordsOf(service).filter((word) => !wordsOf(vendor.name).includes(word)) : [];
  const matches = Object.keys(history.parts).filter((name) => (!region || !/ in [a-z]{2}-/.test(name) || name.includes(region)) && (needed.length ? needed.every((word) => flat(name).includes(` ${word} `)) || /^MULTIPLE/.test(name) : wordsOf(name).some((word) => own.includes(word))));
  const named = Boolean(service) || matches.length > 0;
  const exact = needed.length ? matches.filter((name) => wordsOf(name.replace(/ in [a-z]{2}-.*$/, "")).length === needed.length) : [];
  const pool = named ? (exact.length ? [...exact, ...matches.filter((name) => /^MULTIPLE/.test(name))] : matches) : Object.keys(history.parts);
  const scored = pool.map((name) => ({ name, lost: covered(history.parts[name], from, to) })).sort((a, b) => b.lost - a.lost);
  const inside = history.events.filter(({ start, end }) => end >= from && start <= to).filter(({ parts }) => !named || parts.length === 0 || parts.some((part) => matches.includes(part)));
  const worst = scored[0]?.lost ? scored[0] : null;
  return { worst, named, inside, serious: inside.filter(({ impact }) => ["major", "critical"].includes(impact)), lost: worst?.lost ?? 0, region };
}

// Two vendors held side by side over the same period.
async function sideBySide(text, when, now) {
  const words = flat(text);
  const list = [...new Set(names.filter(({ name, vendor }) => words.includes(name) && (!WORDS.has(name.trim()) || text.includes(vendor.name))).map(({ vendor }) => vendor))].filter((one, _, all) => !all.some((other) => other !== one && flat(other.name).includes(flat(one.name))));
  if (list.length < 2 || !/\b(?:or|vs|versus|and|compare\w*|than|which|both)\b/i.test(text) || /\d\s*%/.test(text)) return null;
  let bare = text;
  for (const { name } of list) bare = bare.replaceAll(name, " ");
  const rows = await Promise.all(list.slice(0, 3).map(({ name }) => checkSla({ service: name, period: when, question: `${name}: ${bare.replace(/\b(?:or|vs|versus|and|than|which)\b/gi, " ")}` }, now)));
  const read = rows.filter(({ uptime_pct: up }) => up !== null && up !== undefined).sort((a, b) => b.uptime_pct - a.uptime_pct);
  const show = (row) => `${row.service} ${row.uptime_pct === null ? "has no public record that I can read" : `was up ${percent(row.uptime_pct)}, with ${row.downtime_minutes} minutes of downtime`}${row.sla_target_pct ? ` against a ${row.sla_target_pct}% commitment` : ""}`;
  const tie = read.length > 1 && read[0].uptime_pct === read[1].uptime_pct;
  const lead = read.length < 2 ? "I can't rank them, because only one keeps a record that I can read." : tie ? "They were level." : `${read[0].service} had the better uptime.`;
  return { service: rows.map(({ service }) => service).join(", "), uptime_pct: read[0]?.uptime_pct ?? null, sla_target_pct: read[0]?.sla_target_pct ?? null, compliant: null, period: rows[0].period, checked_at: new Date(now).toISOString(), answer: `${lead} From ${rows[0].period}, by their own status pages, ${rows.map(show).join(", and ")}. Status pages are the vendors' own counts, so your monitoring may show more.` };
}

export async function checkSla({ service: asked, period: when = "", question = "" }, now = Date.now()) {
  const text = [question, ...[asked, when].filter((one) => one && !question.includes(one))].filter(Boolean).join("\n").trim();
  const today = new Date(now).toISOString().slice(0, 10);
  const vendor = vendorIn(asked) ?? vendorIn(question) ?? pageOnly(asked) ?? pageOnly(question);
  const service = vendor && (serviceIn(vendor, asked) ?? serviceIn(vendor, question));
  const name = service?.[0] ?? vendor?.name ?? null;
  const target = service?.[1] ?? vendor?.uptime ?? null;
  const steps = service?.[2]?.length ? service[2] : (vendor?.tiers.length === 1 && vendor.tiers[0][1] === 100 ? [] : vendor?.tiers ?? []).map(([below, credit], i) => [i === 0 && target ? target : below, credit]).filter(([below], i) => i === 0 || below < target);
  // Amazon's middle step is 30% for EC2 and 25% for its other services.
  if (vendor?.name === "AWS" && service && service[0] !== "Amazon EC2") for (const step of steps) if (step[1] === 30) step[1] = 25;
  const both = await sideBySide(text, when, now);
  if (both) return both;
  // "Vendor X says it had 100% uptime in May. True?" is checked against the record, not taken as the result.
  const outage = vendor && lengths(text).length === 1 && !/\d\s*%/.test(text) && /\b(?:down|offline|outage|unavailable)\b/i.test(text) ? lengths(text)[0].seconds : null;
  const claimed = vendor && (outage !== null || (!lengths(text).length && [...text.matchAll(/\d\s*%/g)].length === 1)) && /\b(?:claim\w*|says?|said|true|correct|accurate|right|really|actually)\b/i.test(question || asked);
  const brought = claimed ? null : fromFigures(text, { target, steps, service: name ?? (asked.length < 60 && !/[?%]/.test(asked) ? asked : null), period: when && when.length < 60 ? when : null });
  if (brought) return brought;
  if (!vendor) {
    const known = slaAdvice(text);
    if (known && (/\?|\b(?:how|what|why|explain|difference)\b/i.test(text) && !/\b(?:did|does|is|was|has)\s+(?!an? |the sla|a )[A-Z]/.test(text))) return { answer: /^\W*(?:is|does|do|did|has|have|are|was|were)\b/i.test(question || asked) && /\b(?:our|my|its|their|the)\b/i.test(text) && !/\bsame as\b/i.test(text) ? `I can't tell from here, because no figures came with the question and I have no public record for that service. Send the promise and what happened, such as the target, how many cases met it or the minutes of downtime, and I'll say whether it was met. ${known}` : known };
    if (!/[a-z]{3}/i.test(text)) throw badInput("Name the service, or give its promised uptime and what it achieved.");
    return { service: asked.slice(0, 80), uptime_pct: null, sla_target_pct: figures(text, stepsIn(text)).lone, compliant: null, period: when || null, answer: `I can't judge ${asked.length < 60 ? asked : "that service"}: I have no published uptime commitment or public incident record for it. Send the promised uptime and either the uptime achieved or the downtime, and I'll work out whether the SLA was met and by how much.` };
  }
  const range = lastWhole(when, today) ?? readPeriod(when, today) ?? lastWhole(question, today) ?? readPeriod(question, today) ?? [addDays(today, -30), today];
  const [from, to] = [Date.parse(`${range[0]}T00:00:00Z`), Math.min(now, Date.parse(`${range[1]}T00:00:00Z`) + 86_400_000)];
  if (from > now) throw badInput("That period hasn't started yet.");
  let failed = false;
  let history = await record(vendor, service?.[0], now, from, to).catch(() => { failed = true; return null; });
  if (!history || history.oldest > from) history = reported(vendor.name, from, to) ?? history;
  const by = history?.own ? "its own incident report" : "its own status page";
  const plan = { enterprise: "the enterprise plan", premium: "the premium plan", business: "the business plan", pro: "the pro plan", paid: "paid plans" }[BIG.slice(0, 3).includes(vendor.name) ? "" : vendor.plan];
  const promise = target ? `${name} publishes a ${target}% uptime commitment${plan ? ` for ${plan}` : ""}` : `${vendor.name} publishes no uptime commitment`;
  const terms = steps.length ? ` Credits: ${steps.map(([below, credit]) => `${credit}% below ${below}%`).join(", ")}.` : "";
  const claim = vendor.days && target ? ` Claim within ${vendor.days} days${vendor.from && /^(?:incident date|end|month|billing)/.test(vendor.from) ? ` of the ${vendor.from.replace(/^end of /, "end of the ")}` : ""}.` : "";
  // "Is its SLA 99.99%?" asks about the promise itself.
  const stated = /\b(?:is|does|do|has|have|offer\w*|promis\w*|guarante\w*)\b[^?]*\bsla\b[^?]*%|%[^?]*\bsla\b/i.test(question || asked) && !/\b(?:met|meet\w*|compli\w*|breach\w*|achiev\w*|violat\w*|did|was|kept|keep\w*|hit|honou?r\w*|deliver\w*|maintain\w*)\b/i.test(text) ? figures(text, []).lone : null;
  const opens = stated === null ? "" : stated === target ? "Yes. " : "No. ";
  const heard = claimed && outage !== null ? outage : null;
  const aim = (stated === null ? figures(text, []).lone : null) ?? target;
  const base = { service: name, sla_target_pct: aim, period: span(range), credit_tiers: steps.map(([below, credit]) => `${credit}% below ${below}%`) };
  const wantsTerms = /^\W*(?:what|which|how much|how many)\b/i.test(question || asked) && !/\b(?:met|meet\w*|compli\w*|breach\w*|achiev\w*|actual\w*|violat\w*|within|was|were|did|kept|stay\w*)\b/i.test(text);
  const partial = history?.oldest && history.oldest > from;
  const start = partial ? history.oldest : from;
  if (!history || start >= to) return { ...base, uptime_pct: null, compliant: null, answer: `${opens}${promise}.${terms}${claim} ${history ? `Its status page goes back only to ${day(new Date(history.oldest).toISOString().slice(0, 10))}` : failed ? "Its incident record didn't answer just now" : "It has no public incident record that I can read"}, so I can't say whether it was met in ${span(range)}. Send the measured uptime or the downtime and I'll work it out.` };
  const { worst, named, inside, serious, lost, region } = measure(history, { service: name === vendor.name ? null : name, vendor, text, from: start, to });
  const seconds = (to - start) / 1000;
  const uptime = Math.max(0, 100 - (lost / seconds) * 100);
  const met = aim ? uptime >= aim : null;
  const who = named ? name === vendor.name ? worst?.name ?? name : name : vendor.name;
  const where = worst && (worst.name !== who) ? ` The part most affected was ${worst.name.replace(/^(.+) - \1$/, "$1")}.` : "";
  const biggest = [...serious].sort((a, b) => (b.end - b.start) - (a.end - a.start))[0];
  const seen = `${partial ? `Its page lists incidents only from ${day(new Date(start).toISOString().slice(0, 10))}. ` : ""}${lost ? `${history.own ? "Its report" : "Its status page"} adds up to ${sayLength(lost)} of downtime${worst.name === who || !named ? "" : " that counts"}, so uptime was about ${percent(uptime)}.` : `${history.own ? "Its report" : "Its status page"} shows no outage${named && name !== vendor.name ? " there" : ""} in that time, so uptime was 100% by that record.`}${where}${biggest ? ` ${serious.length === 1 ? "The one serious incident" : `The longest of ${serious.length} serious incidents`} was "${biggest.title}" on ${day(new Date(biggest.start).toISOString().slice(0, 10))}.` : inside.length ? ` It lists ${inside.length} smaller ${inside.length === 1 ? "incident" : "incidents"}.` : ""}`;
  const credit = met === false && aim === target ? creditFor(uptime, steps) : null;
  const bigger = heard === null ? null : lost >= heard * 0.98;
  const less = /\b(?:less|under|fewer|below|at most|no more) than\b|\bunder\b/i.test(text);
  const judged = heard !== null ? `${bigger !== less ? "Yes" : "No"}, by ${by}: ${who} had ${lost ? sayLength(lost) : "no"} downtime from ${span([new Date(start).toISOString().slice(0, 10), range[1] > today ? today : range[1]])}, against the ${sayLength(heard)} claimed.` : met === null ? `${promise}, so there is no SLA to meet.` : `${wantsTerms || stated !== null ? "" : leadFor(met, question || asked)}${who}${region ? ` in ${region}` : ""} ${met ? "met" : "missed"} ${aim === target ? `its ${aim}% SLA` : `${claimed ? "the claimed" : "a"} ${aim}%${claimed ? "" : " target"}`} from ${span([new Date(start).toISOString().slice(0, 10), range[1] > today ? today : range[1]])}, by ${by}.`;
  return {
    ...base, uptime_pct: Number(uptime.toFixed(4)), compliant: met, downtime_minutes: Number((lost / 60).toFixed(1)), incidents: serious.slice(0, 6).map(({ title, start: at }) => `${new Date(at).toISOString().slice(0, 10)}: ${title}`), checked_at: new Date(now).toISOString(),
    answer: `${wantsTerms || opens ? `${opens}${promise}.${terms} ` : ""}${judged} ${seen}${credit ? ` That level earns a ${credit}% credit.${claim}` : ""}${wantsTerms || opens || aim !== target || !target ? "" : ` ${promise}.`} Your own contract and monitoring decide a claim.`,
  };
}
