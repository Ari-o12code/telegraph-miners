import { badInput } from "../../lib/errors.js";
import { sayLength } from "../../lib/duration.js";
import { NAMES, findPool, networkIn, tradesOf } from "./market.js";
import { fromWords, grade, readTrades } from "./signs.js";

const EVM = /(?<![0-9a-zA-Z])0x[0-9a-f]{40}(?![0-9a-zA-Z])/i;
const SOLANA = /(?<![0-9a-zA-Z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![0-9a-zA-Z])/;
const PAIR = /\b([A-Z][A-Z0-9]{1,9})\s*[/-]\s*(W?ETH|USDC|USDT|W?BNB|W?SOL|DAI|WBTC|W?AVAX|USD)\b/;
const TALK = new Set("is are was were does do did has have there any the a an of on in for to and or by with from this that it its be been being show shows signs sign evidence wash trading trade trades traded traders volume detect detection check analyze analyse assess whether if token tokens coin pool pools pair pairs market markets dex exchange suspicious fake artificial inflated manipulation manipulated likely how much what which percent percentage share recent today now last hours day days week 24h please tell me crypto memecoin project contract address organic real genuine legit activity uniswap pancakeswap raydium aerodrome sushiswap curve ethereum base arbitrum optimism polygon bsc bnb chain solana avalanche tron network mainnet v2 v3 v4 nft collection price can you could would i we my our".split(" "));
const LABEL = { likely: "Wash trading is likely", suspicious: "There are some signs of wash trading, but they don't settle it", no_clear_sign: "There is no clear sign of wash trading" };
const list = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join("; ")}; and ${items.at(-1)}`);
const money = (value) => `$${Math.round(value).toLocaleString("en-US")}`;

const TOPICS = [
  [/\bhow (?:do|does|can|would|to)\b[^?]*\b(?:detect|spot|identif\w*|find|tell|flag|prove|measure|estimat\w*)\b|\bdetect\w*\b[^?]*\b(?:method|technique|approach|heuristic)\w*/i, "Look for trades that leave nobody's holdings changed. The strongest signs are wallets that buy and sell back equal amounts, sellers and buyers funded from one address, an asset that returns to its first owner, and volume far above the pool's liquidity. Regular sizes and timing add weight. Check each against market makers and arbitrage bots, which also trade both ways."],
  [/\b(?:legal|illegal|law|prohibit\w*|crime|penalt\w*|regulat\w*|sec|cftc)\b/i, "Wash trading is illegal in US securities and futures markets, under the Securities Exchange Act of 1934 and the Commodity Exchange Act, and the EU bans it as market manipulation, with MiCA covering crypto-assets. US authorities have also charged crypto market makers over it. For tax, a wash sale is a different rule about claiming losses."],
  [/\bwash sale/i, "A wash sale is a tax rule: in the US, a loss can't be claimed if you buy the same or a substantially identical security within 30 days before or after the sale. Wash trading is market manipulation, where someone trades with themselves to fake volume. The names are alike, but one is a tax matter and the other is an offence."],
  [/\bmarket[- ]mak\w+|\barbitrag\w+|\bfalse positiv\w*|\bdifferen\w+|\bdistinguish\w*/i, "A market maker trades both ways with other people and earns the spread, so its inventory moves and its counterparties are unrelated. A wash trader has the same owner on both sides, takes no market risk and only pays fees. Two-way volume alone doesn't prove it, so look at who funded the wallets and who was on the other side."],
  [/\bnfts?\b/i, "In NFTs, the usual signs are the same token sold back and forth between a few wallets, buyers funded by the seller, prices far above the floor with zero fees, and marketplaces that pay rewards for volume. A token that returns to an earlier owner within days at a similar price is the clearest one."],
  [/\bwhy\b|\bmotiv\w*|\breasons?\b|\bincentiv\w*|\bpurpose\b/i, "People wash trade to make an asset look popular, climb volume rankings, win a listing, farm rewards or airdrops, or set a false price before selling. It costs only fees, so it is most common where fees are low or rebates and rewards are high."],
  [/\bwash[- ]?trad\w*/i, "Wash trading is buying and selling the same asset with yourself, or with someone acting with you, to make volume look real. No risk or ownership really changes hands. It misleads others about demand, price and liquidity, and it is banned in most regulated markets."],
];

function yes(text, verdict) {
  const asked = text.match(/[^.!?\n]*\?/g)?.at(-1) ?? "";
  if (!/^\W*(?:is|are|was|were|does|do|did|has|have|could|can)\b|,\s*(?:is|are|does|could)\b/i.test(asked) || verdict === "suspicious") return "";
  const clean = /\b(?:organic|genuine|real|legit\w*|natural|clean|normal)\b/i.test(asked) && !/\bwash\b|\bfake\b|\bmanipulat\w*/i.test(asked);
  return (verdict === "likely") !== clean ? "Yes. " : "No. ";
}

export async function detectWash({ subject, question = "" }) {
  const text = question.includes(subject) ? question : `${question}\n${subject}`.trim();
  const told = fromWords(text);
  const address = text.match(EVM)?.[0] ?? text.match(SOLANA)?.[0] ?? null;
  if (told && !(address && /\b(?:check|scan|look at|analy[sz]e)\b/i.test(text) && told.score < 0.3)) {
    const { score, verdict, signs, calm, share } = told;
    return {
      subject: subject.slice(0, 120), verdict, score, wash_volume_pct: share, signals: signs.length ? signs : calm, summary: LABEL[verdict],
      answer: `${yes(text, verdict)}${LABEL[verdict]}, at ${score} out of 1 on the facts given.${signs.length ? ` ${signs.length === 1 ? "The sign is" : "The signs are"} that ${list(signs)}.` : ""}${calm.length ? ` Against it: ${list(calm)}.` : ""}${share !== null ? ` The share of volume in question is ${share}%.` : ""} ${verdict === "no_clear_sign" ? "To be surer, check who funded the main wallets and whether they trade with each other." : "To prove it, show that one party controls both sides: a shared funding wallet, assets that come back to the first owner, or no net change in holdings. Leave market makers and arbitrage bots out first."}`,
    };
  }
  const pair = text.match(PAIR);
  const words = pair ? `${pair[1]}/${pair[2]}` : (subject.length < 60 && !/[?.]/.test(subject) ? subject : text).split(/[^\p{L}\p{N}$]+/u).filter((word) => word && !TALK.has(word.toLowerCase())).map((word) => word.replace(/^\$/, "")).slice(0, 3).join(" ");
  const known = TOPICS.find(([pattern]) => pattern.test(text));
  // A token is named by its ticker, a dollar sign or a capital inside the sentence.
  const token = pair || /\$[A-Za-z]/.test(text) || [...text.replace(/\b(?:NFTs?|DEX|CEX|SEC|CFTC|US|EU|UK|AMM|MEV|DeFi|MiCA|Wash|Is|Are|Does|What|How|Why|When|Can|Ethereum|Base|Solana|Polygon|Arbitrum|Uniswap|Bitcoin)\b/g, " ").matchAll(/\b[A-Z][A-Za-z0-9]+/g)].length > 0 || (!known && words);
  if (!address && (!words || (known && !token))) {
    if (known) return { answer: known[1] };
    throw badInput("Name a token, pair or pool address, or describe the trades.");
  }
  const network = networkIn(text);
  const pool = await findPool({ address, words, network });
  const trades = await tradesOf(pool).catch(() => []);
  const found = trades.length >= 10 ? readTrades(trades) : null;
  const { score, verdict, signs } = grade(found, pool);
  const span = found ? Math.max(1, (Math.max(...trades.map(({ at }) => at)) - Math.min(...trades.map(({ at }) => at))) / 1000) : null;
  const where = NAMES[pool.network] ?? pool.network;
  const facts = `${found ? `I read the last ${found.trades} trades, over ${sayLength(span)}: ${money(found.total_usd)} from ${found.wallets} wallets, of which ${found.circular_pct}% was bought and sold back by the same wallet and the five largest wallets made ${found.top_pct}%.` : "Too few recent trades to study wallet by wallet."} The day's volume is ${money(pool.volume)} against ${money(pool.depth)} in the pool, from ${pool.trades.toLocaleString("en-US")} trades by ${pool.traders.toLocaleString("en-US")} traders.`;
  return {
    subject: `${pool.name} on ${where}`, pool_address: pool.address, verdict, score, wash_volume_pct: found?.circular_pct ?? null, signals: signs.length ? signs : ["no strong sign in recent trades"], volume_24h_usd: Math.round(pool.volume), liquidity_usd: Math.round(pool.depth), trades_read: found?.trades ?? 0, summary: LABEL[verdict], source: "GeckoTerminal",
    answer: `${yes(text, verdict)}${LABEL[verdict]} in ${pool.name} on ${where}, at ${score} out of 1.${signs.length ? ` ${signs.length === 1 ? "The sign is" : "The signs are"} that ${list(signs)}.` : ""} ${facts} Arbitrage bots and market makers also trade both ways, so the ${found ? "sold-back share is an upper limit" : "figures are a first look"} and not proof. Data from GeckoTerminal.`,
  };
}
