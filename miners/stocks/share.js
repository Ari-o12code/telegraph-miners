import { badInput, notCovered, unavailable } from "../../lib/errors.js";
import { minute } from "../../lib/feeds.js";
import { CHAINS } from "../chain/chains.js";
import { LATEST, inUnits, read, readBlock } from "../chain/rpc.js";
import { ROWS } from "./feeds.js";

const LATEST_ROUND = "0xfeaf968c";
const DECIMALS = "0x313ce567";
// A share price stands still while the exchange is closed, for up to a holiday weekend.
const CLOSED_MS = 4.5 * 86_400_000;

const FEEDS = new Map();
for (const row of ROWS.trim().split("\n")) {
  const [ticker, chain, proxy, decimals] = row.split("|");
  if (!FEEDS.has(ticker)) FEEDS.set(ticker, []);
  FEEDS.get(ticker).push({ chain, proxy, decimals: Number(decimals) });
}

const COMPANY = {
  AAPL: "Apple", MSFT: "Microsoft", AMZN: "Amazon", GOOGL: "Alphabet (Class A)", META: "Meta Platforms", NVDA: "Nvidia", TSLA: "Tesla", COIN: "Coinbase", MSTR: "Strategy (MicroStrategy)", SPY: "SPDR S&P 500 ETF", QQQ: "Invesco QQQ ETF",
  PFE: "Pfizer", MS: "Morgan Stanley", GME: "GameStop", JPM: "JPMorgan Chase", NFLX: "Netflix", MRNA: "Moderna", NOW: "ServiceNow", ORCL: "Oracle", PLTR: "Palantir", SNDK: "Sandisk", INTC: "Intel", AMD: "Advanced Micro Devices", CRCL: "Circle Internet Group",
  SPCX: "SpaceX", SHV: "iShares Short Treasury Bond ETF", STRC: "Strategy's STRC preferred stock", TBLL: "Invesco Short Term Treasury ETF",
};
const NAMES = {
  apple: "AAPL", microsoft: "MSFT", amazon: "AMZN", "amazon.com": "AMZN", alphabet: "GOOGL", google: "GOOGL", meta: "META", "meta platforms": "META", facebook: "META", nvidia: "NVDA", tesla: "TSLA", coinbase: "COIN", microstrategy: "MSTR", "strategy inc": "MSTR",
  "s&p 500 etf": "SPY", spdr: "SPY", "invesco qqq": "QQQ", "nasdaq 100 etf": "QQQ", "nasdaq-100 etf": "QQQ", pfizer: "PFE", "morgan stanley": "MS", gamestop: "GME", jpmorgan: "JPM", "jp morgan": "JPM", "j.p. morgan": "JPM", netflix: "NFLX", moderna: "MRNA",
  servicenow: "NOW", oracle: "ORCL", palantir: "PLTR", sandisk: "SNDK", intel: "INTC", "advanced micro devices": "AMD", "circle internet": "CRCL", spacex: "SPCX", "space exploration technologies": "SPCX",
};
// Tickers that are also words in capitals, so a sentence needs more than the word itself.
const WORDS = new Set(["NOW", "MS", "COIN"]);

export function parseTicker(text) {
  const asked = text.trim().replace(/[?!.,"']+$/, "");
  const whole = asked.toUpperCase().replace(/^(?:\$|NASDAQ:\s*|NYSE:\s*|NYSEARCA:\s*)/, "").replace(/(?:\.US|\.O|\.N| US| STOCK| SHARES?)$/, "");
  if (FEEDS.has(whole)) return whole;
  const marked = text.match(/\((?:\s*(?:NASDAQ|NYSE|NYSEARCA)\s*:)?\s*\$?([A-Za-z]{1,5}(?:\.[A-Z])?)\s*\)/)?.[1] ?? text.match(/(?:\$|\b(?:NASDAQ|NYSE|NYSEARCA):\s*)([A-Za-z]{1,5}(?:\.[A-Z])?)\b/)?.[1];
  if (marked) {
    if (FEEDS.has(marked.toUpperCase())) return marked.toUpperCase();
    throw notCovered(`I have no on-chain price feed for ${marked.toUpperCase()}.`);
  }
  const loose = ` ${text.toLowerCase().replace(/['’]s\b/g, "").replace(/[^a-z0-9&. -]+/g, " ").replace(/\.(?= |$)/g, "").replace(/\s+/g, " ")} `;
  const name = Object.keys(NAMES).filter((key) => loose.includes(` ${key} `)).sort((a, b) => b.length - a.length)[0];
  if (name) return NAMES[name];
  const shouted = (text.match(/\b[A-Z]{2,5}\b/g) ?? []).find((word) => FEEDS.has(word) && (!WORDS.has(word) || new RegExp(`\\b(?:ticker|symbol|price of|shares? of|stock) ${word}\\b|\\b${word}(?:['’]s)? (?:stock|shares?|ticker|equity)\\b`).test(text)));
  if (shouted) return shouted;
  if (!asked) throw badInput("ticker must be a US share, for example AAPL.");
  throw notCovered(`I have no on-chain price feed for ${asked.slice(0, 40)}. I read ${[...FEEDS.keys()].join(", ")}.`);
}

function ago(ms) {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  const [size, unit] = minutes < 90 ? [minutes, "minute"] : minutes < 2880 ? [Math.round(minutes / 60), "hour"] : [Math.round(minutes / 1440), "day"];
  return size === 0 ? "moments ago" : `${size} ${unit}${size === 1 ? "" : "s"} ago`;
}

async function readShare({ chain, proxy, decimals }, now) {
  const on = CHAINS[chain];
  const call = (data) => ["eth_call", [{ to: proxy, data }, "latest"]];
  return read(on, [call(LATEST_ROUND), call(DECIMALS), LATEST], ([round, places, latest]) => {
    const words = /^0x(?:[0-9a-f]{64}){5}$/i.test(round ?? "") ? round.slice(2).match(/.{64}/g).map((word) => BigInt(`0x${word}`)) : null;
    if (!words || !/^0x[0-9a-f]{64}$/i.test(places ?? "") || Number(BigInt(places)) !== decimals) throw unavailable(`The feed on ${on.name} sent an unreadable answer. Try again shortly.`);
    const updated = Number(words[3]) * 1000;
    if (words[1] <= 0n || words[1] >> 255n || now - updated > CLOSED_MS) throw unavailable(`The feed on ${on.name} has no recent value. Try again later.`);
    return { price: Number(inUnits(words[1], decimals)), updated, feed: proxy, network: on.name, block: readBlock(latest, on.name).number };
  });
}

export async function share({ ticker: text }, now = Date.now()) {
  const ticker = parseTicker(text);
  const found = (await Promise.allSettled(FEEDS.get(ticker).map((feed) => readShare(feed, now)))).filter(({ status }) => status === "fulfilled").map(({ value }) => value);
  if (found.length === 0) throw unavailable("No share price feed answered. Try again shortly.");
  // Each network's feed writes a new price at its own moment, so take the newest.
  const { price, updated, feed, network, block } = found.sort((a, b) => b.updated - a.updated)[0];
  const amount = Math.round(price * 100) / 100;
  const at = new Date(updated).toISOString();
  return {
    ticker, company: COMPANY[ticker], price_usd: amount, currency: "USD", updated_at: at, network, feed, block, source: `Chainlink ${ticker}/USD feed on ${network}`,
    answer: `${COMPANY[ticker]} (${ticker}) is $${amount.toLocaleString("en-US", { minimumFractionDigits: 2 })} a share. That is Chainlink's ${ticker}/USD price on ${network}, last updated ${minute(at)}, ${ago(now - updated)}.`,
  };
}
