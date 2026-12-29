import { edgeCache, fetchText } from "../../lib/upstream.js";

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (text) => text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (whole, dec, hex, name) => (dec || hex ? String.fromCodePoint(Math.min(0x10ffff, parseInt(dec ?? hex, dec ? 10 : 16))) : ENTITIES[name] ?? whole));
const tidy = (text, max = 220) => decode(decode(text ?? "")).replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f<>]+/g, " ").replace(/\s*[\u2013-\u2015]\s*/g, ", ").replace(/\s+/g, " ").trim().slice(0, max);

function safeLink(text) {
  try {
    const url = new URL(decode(text ?? "").trim());
    const real = url.hostname.endsWith("bing.com") ? new URL(url.searchParams.get("url")) : url;
    return real.protocol === "https:" || real.protocol === "http:" ? real.href.slice(0, 600) : null;
  } catch {
    return null;
  }
}

export function readItems(xml) {
  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map(([, item]) => {
    const field = (name) => item.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i"))?.[1];
    const source = tidy(field("source") ?? field("News:Source"), 80);
    const title = tidy(field("title"));
    const at = Date.parse(tidy(field("pubDate"), 60));
    return { title: source && title.endsWith(` - ${source}`) ? title.slice(0, -source.length - 3) : title, source, url: safeLink(field("link")), at: Number.isFinite(at) ? at : null };
  }).filter(({ title, url }) => title.length > 8 && url);
}

// Front pages, for when no topic is named.
const PRESS = [["BBC News", "https://feeds.bbci.co.uk/news/rss.xml"], ["The Guardian", "https://www.theguardian.com/international/rss"], ["NPR", "https://feeds.npr.org/1001/rss.xml"]];
const FEEDS = {
  google: { name: "Google News", hosts: ["news.google.com"], url: (topic, days) => (topic ? `https://news.google.com/rss/search?${new URLSearchParams({ q: `${topic} when:${days}d`, hl: "en-US", gl: "US", ceid: "US:en" })}` : "https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en") },
  bing: { name: "Bing News", hosts: ["www.bing.com"], url: (topic, days) => `https://www.bing.com/news/search?${new URLSearchParams({ q: topic || "top stories", format: "rss", setlang: "en-us", cc: "us", qft: days <= 1 ? 'interval="7"' : days <= 7 ? 'interval="8"' : 'interval="9"' })}` },
  wide: { name: "Bing News", hosts: ["www.bing.com"], url: (topic) => `https://www.bing.com/news/search?${new URLSearchParams({ q: topic, format: "rss", setlang: "en-us", cc: "us" })}` },
};

export async function readFeed(kind, topic, days) {
  const { name, hosts, url } = FEEDS[kind];
  const { text } = await fetchText(url(topic, days), { hosts, name, timeoutMs: 5000, moves: 1, cf: edgeCache(300) });
  return readItems(text).map((one) => ({ ...one, feed: name }));
}

export async function readFrontPages() {
  const read = await Promise.allSettled(PRESS.map(async ([name, url]) => {
    const { text } = await fetchText(url, { hosts: [new URL(url).hostname], name, timeoutMs: 5000, moves: 1, cf: edgeCache(300) });
    return readItems(text).slice(0, 12).map((one) => ({ ...one, source: name, feed: name }));
  }));
  const good = read.filter(({ status }) => status === "fulfilled").map(({ value }) => value);
  return Array.from({ length: 12 }, (_, turn) => good.map((page) => page[turn]).filter(Boolean)).flat();
}
