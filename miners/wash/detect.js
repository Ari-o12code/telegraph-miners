import { badInput } from "../../lib/errors.js";
import { sayLength } from "../../lib/duration.js";
import { findMarket, networkIn } from "./market.js";
import { readCollection } from "./onchain.js";
import { fromWords, grade, gradeCollection, readMoves, readTrades } from "./signs.js";

const EVM = /(?<![0-9a-zA-Z])0x[0-9a-f]{40}(?![0-9a-zA-Z])/i;
const SOLANA = /(?<![0-9a-zA-Z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![0-9a-zA-Z])/;
// Well-known collections. The name is read back from the contract.
const COLLECTIONS = [
  [/\bbayc\b|\bbored apes?\b(?! kennel)/i, "0xbc4ca0eda7647a8ab7c2061c2e118a18a936f13d"], [/\bmayc\b|\bmutant apes?\b/i, "0x60e4d786628fea6478f785a6d7e704777c86a7c6"], [/\bpudgy penguins?\b/i, "0xbd3531da5cf5857e7cfaa92426877b022e612cf8"],
  [/\bazuki\b/i, "0xed5af388653567af2f388e6224dc7c4b3241c544"], [/\bdoodles?\b/i, "0x8a90cab2b38dba80c64b7734e58ee1db38b8992e"], [/\bmilady\b/i, "0x5af0d9827e0c53e4799bb226655a1de152a425a5"], [/\bmeebits?\b/i, "0x7bd29408f11d2bfc23c34f18275bbf23bb716bc7"], [/\bterraforms?\b/i, "0x4e1f41613c9084fdb9e34e11fae9412427480e56"],
];
const PAIR = /\b([A-Z][A-Z0-9]{1,9})\s*[/-]\s*(W?ETH|USDC|USDT|W?BNB|W?SOL|DAI|WBTC|W?AVAX|USD)\b/;
const TALK = new Set("is are was were does do did has have there any the a an of on in for to and or by with from this that it its be been being show shows signs sign evidence wash trading trade trades traded traders volume detect detection check analyze analyse assess whether if token tokens coin pool pools pair pairs market markets dex exchange suspicious fake artificial inflated manipulation manipulated likely how much what which percent percentage share recent today now last hours day days week 24h please tell me crypto memecoin project contract address organic real genuine legit activity uniswap pancakeswap raydium aerodrome sushiswap curve ethereum base arbitrum optimism polygon bsc bnb chain solana avalanche tron network mainnet v2 v3 v4 nft collection price can you could would i we my our".split(" "));
const LABEL = { likely: "Wash trading is likely", suspicious: "There are some signs of wash trading, but they don't settle it", no_clear_sign: "There is no clear sign of wash trading" };
const list = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join("; ")}; and ${items.at(-1)}`);
const figure = (value) => (value >= 100 ? Math.round(value) : Number(value.toPrecision(3))).toLocaleString("en-US");
const sum = (value, unit) => (unit === "$" ? `$${figure(value)}` : `${figure(value)} ${unit}`);

const TOPICS = [
  [/\bhow (?:do|does|can|would|to)\b[^?]*\b(?:detect|spot|identif\w*|find|tell|flag|prove|measure|estimat\w*)\b|\bdetect\w*\b[^?]*\b(?:method|technique|approach|heuristic)\w*|\b(?:metrics?|signs?|signals?|indicators?|red flags?|patterns?|clues?|tools?)\b[^?]*\b(?:of|for|reveal\w*|show\w*|suggest\w*|indicat\w*|detect\w*|expos\w*)\b/i, "Look for trades that leave nobody's holdings changed. The strongest signs are wallets that buy and sell back equal amounts, sellers and buyers funded from one address, an asset that returns to its first owner, and volume far above the pool's liquidity. Regular sizes and timing add weight. Check each against market makers and arbitrage bots, which also trade both ways."],
  [/\b(?:legal|illegal|law|prohibit\w*|crime|penalt\w*|regulat\w*|sec|cftc)\b/i, "Wash trading is illegal in US securities and futures markets, under the Securities Exchange Act of 1934 and the Commodity Exchange Act, and the EU bans it as market manipulation, with MiCA covering crypto-assets. US authorities have also charged crypto market makers over it. For tax, a wash sale is a different rule about claiming losses."],
  [/\bwash sale/i, "A wash sale is a tax rule: in the US, a loss can't be claimed if you buy the same or a substantially identical security within 30 days before or after the sale. Wash trading is market manipulation, where someone trades with themselves to fake volume. The names are alike, but one is a tax matter and the other is an offence."],
  [/\bmarket[- ]mak\w+|\barbitrag\w+|\bfalse positiv\w*|\bdifferen\w+|\bdistinguish\w*/i, "A market maker trades both ways with other people and earns the spread, so its inventory moves and its counterparties are unrelated. A wash trader has the same owner on both sides, takes no market risk and only pays fees. Two-way volume alone doesn't prove it, so look at who funded the wallets and who was on the other side."],
  [/\bnfts?\b/i, "In NFTs, the usual signs are the same token sold back and forth between a few wallets, buyers funded by the seller, prices far above the floor with zero fees, and marketplaces that pay rewards for volume. A token that returns to an earlier owner within days at a similar price is the clearest one."],
  [/\bwhy\b|\bmotiv\w*|\breasons?\b|\bincentiv\w*|\bpurpose\b/i, "People wash trade to make an asset look popular, climb volume rankings, win a listing, farm rewards or airdrops, or set a false price before selling. It costs only fees, so it is most common where fees are low or rebates and rewards are high."],
  [/\bwash[- ]?trad\w*/i, "Wash trading is buying and selling the same asset with yourself, or with someone acting with you, to make volume look real. No risk or ownership really changes hands. It misleads others about demand, price and liquidity, and it is banned in most regulated markets."],
];

function yes(text, verdict) {
  const asked = text.match(/[^.!?\n]*\?/g)?.at(-1) ?? "";
  if (!/^\W*(?:is|are|was|were|does|do|did|has|have|could|can|(?:it )?wash trading(?=\W*$))\b|,\s*(?:is|are|does|could)\b/i.test(asked) || verdict === "suspicious") return "";
  const clean = /\b(?:organic|genuine|real|legit\w*|natural|clean|normal)\b/i.test(asked) && !/\bwash\b|\bfake\b|\bmanipulat\w*/i.test(asked);
  return (verdict === "likely") !== clean ? "Yes. " : "No. ";
}

const ADVICE = {
  likely: "To prove it, show that one party controls both sides: a shared funding wallet, assets that come back to the first owner, or no net change in holdings. Leave market makers and arbitrage bots out first.",
  suspicious: "Next, check who funded the main wallets and whether they trade with each other, and leave market makers and arbitrage bots out first.",
  no_clear_sign: "To be surer, check who funded the main wallets and whether they trade with each other.",
};
// A question about the subject in general, rather than about one market.
const GENERAL = /^\W*(?:what(?:'s| is| are| does| makes| counts)|which (?:signs|signals|metrics|tools|methods)|how (?:do|does|can|is|are|would|to)|why|explain|describe|define|is it (?:legal|illegal)|is wash)\b/i;

async function onCollection({ chain, address }, text) {
  const { name, hours, moves } = await readCollection(chain, address);
  const found = readMoves(moves);
  const { score, verdict, signs } = gradeCollection(found);
  const who = `${name ?? "the collection"} (${address})`;
  const few = found.moves < 10;
  return {
    subject: `${name ?? address} NFT collection`, pool_address: address, verdict: few ? "no_clear_sign" : verdict, score, wash_volume_pct: found.returned_pct, signals: signs.length ? signs : ["no strong sign in recent transfers"], trades_read: found.moves, summary: LABEL[few ? "no_clear_sign" : verdict], source: "the chain's own logs",
    answer: `${few ? "" : yes(text, verdict)}${LABEL[few ? "no_clear_sign" : verdict]} in ${who}, at ${score} out of 1.${signs.length ? ` ${signs.length === 1 ? "The sign is" : "The signs are"} that ${list(signs)}.` : ""} I read ${found.moves} wallet-to-wallet transfers of ${found.pieces} pieces between ${found.wallets} wallets over the past ${sayLength(Math.round(hours * 3600))}: ${found.returned} came back to an earlier owner, and ${found.pairs} ${found.pairs === 1 ? "pair" : "pairs"} of wallets traded both ways.${few ? " That is too few to rule it out." : ""} I left out contracts, such as loan vaults. Transfers still include gifts and moves between someone's own wallets, so look at the price and the funding wallet of each repeat sale.`,
  };
}

export async function detectWash({ subject, question = "" }) {
  const text = question.includes(subject) ? question : `${question}\n${subject}`.trim();
  const address = text.match(EVM)?.[0] ?? text.match(SOLANA)?.[0] ?? null;
  const known = TOPICS.find(([pattern]) => pattern.test(text));
  const told = fromWords(text);
  const pair = text.match(PAIR);
  const collection = COLLECTIONS.find(([pattern]) => pattern.test(text))?.[1] ?? null;
  if (known && !address && !pair && !collection && GENERAL.test(question || subject) && !/\d/.test(text) && !(told && told.signs.length > 1)) return { answer: known[1] };
  if (told && !(address && /\b(?:check|scan|look at|analy[sz]e)\b/i.test(text) && told.score < 0.3)) {
    const { score, verdict, signs, calm, share } = told;
    return {
      subject: subject.slice(0, 120), verdict, score, wash_volume_pct: share, signals: signs.length ? signs : calm, summary: LABEL[verdict],
      answer: `${yes(text, verdict)}${LABEL[verdict]}, at ${score} out of 1 on the facts given.${signs.length ? ` ${signs.length === 1 ? "The sign is" : "The signs are"} that ${list(signs)}.` : ""}${calm.length ? ` Against it: ${list(calm)}.` : ""}${share !== null ? ` The share of volume in question is ${share}%${share < 10 ? ", which is small: it breaks the rules if one owner is behind both sides, but the market's volume as a whole is mostly real" : share >= 50 ? ", so most of the volume isn't real demand" : ", enough to distort what the volume says"}.` : ""} ${ADVICE[verdict]}`,
    };
  }
  const words = pair ? `${pair[1]}/${pair[2]}` : (subject.length < 60 && !/[?.]/.test(subject) ? subject : text).split(/[^\p{L}\p{N}$]+/u).filter((word) => word && !TALK.has(word.toLowerCase())).map((word) => word.replace(/^\$/, "")).slice(0, 3).join(" ");
  // A token is named by its ticker, a dollar sign or a capital inside the sentence.
  const token = pair || /\$[A-Za-z]/.test(text) || [...text.replace(/\b(?:NFTs?|DEX|CEX|SEC|CFTC|US|EU|UK|AMM|MEV|DeFi|MiCA|Wash|Is|Are|Does|What|How|Why|When|Can|Ethereum|Base|Solana|Polygon|Arbitrum|Uniswap|Bitcoin)\b/g, " ").matchAll(/\b[A-Z][A-Za-z0-9]+/g)].length > 0 || (!known && words);
  if (!address && !collection && (!words || (known && !token))) {
    if (known) return { answer: known[1] };
    throw badInput("Name a token, pair, collection or pool address, or describe the trades.");
  }
  if (!address && collection) return onCollection({ chain: "ethereum", address: collection }, text);
  const network = networkIn(text);
  const market = await findMarket({ address, words, network }).catch((error) => { if (error.status === 503) return null; throw error; });
  const what = pair ? words : address ?? words;
  if (!market) return { subject: what, verdict: "unknown", score: null, wash_volume_pct: null, signals: [], summary: "The market's trades couldn't be read just now", answer: `I couldn't read ${what}'s trades just now, so I can't say whether they are wash trades. ${TOPICS[0][1]} Send the pool's address on Ethereum, Base, BNB Smart Chain, Polygon, Arbitrum or Optimism and I'll read its trades from the chain.` };
  if (market.collection) return onCollection(market, text);
  if (market.wallet) return { subject: address, verdict: "unknown", score: null, wash_volume_pct: null, signals: [], summary: "A wallet, not a market", answer: `${address} is a wallet and not a market, so I can't grade it alone. ${TOPICS[0][1]} Send the pool, token or collection it trades in and I'll read the trades from the chain.` };
  const found = market.trades.length >= 10 ? readTrades(market.trades) : null;
  const daily = market.hours > 0 ? (market.volume / market.hours) * 24 : 0;
  const { score, verdict, signs } = grade(found, { turnover: market.depth > 0 ? daily / market.depth : 0 });
  const span = found ? Math.max(1, (Math.max(...market.trades.map(({ at }) => at)) - Math.min(...market.trades.map(({ at }) => at))) / 1000) : null;
  const cash = (value) => sum(value, market.unit);
  const quiet = !found && market.count < 10;
  const facts = `${found ? `I read the last ${found.trades} trades wallet by wallet, over ${sayLength(Math.round(span))}: ${cash(found.total_usd)} from ${found.wallets} ${found.wallets === 1 ? "wallet" : "wallets"}, of which ${found.circular_pct}% was bought and sold back by the same wallet and the five largest wallets made ${found.top_pct}%.` : quiet ? `Only ${market.count} ${market.count === 1 ? "trade was" : "trades were"} made in the past ${sayLength(Math.round(market.hours * 3600))}, too few to judge.` : "The wallets behind its trades couldn't be read just now, so this rests on volume alone."} ${market.hours === 24 ? "The day's volume is" : `Volume over the past ${sayLength(Math.round(market.hours * 3600))} is`} ${cash(market.volume)}${market.count ? ` in ${market.count.toLocaleString("en-US")} trades` : ""}, against ${cash(market.depth)} in the pool.`;
  return {
    subject: `${market.name} on ${market.where}`, pool_address: market.address, verdict, score, wash_volume_pct: found?.circular_pct ?? null, signals: signs.length ? signs : ["no strong sign in recent trades"], volume_24h_usd: market.unit === "$" ? Math.round(daily) : null, liquidity_usd: market.unit === "$" ? Math.round(market.depth) : null, trades_read: found?.trades ?? 0, summary: LABEL[verdict], source: market.source,
    answer: `${yes(text, verdict)}${LABEL[verdict]} in ${market.name} on ${market.where}, at ${score} out of 1.${signs.length ? ` ${signs.length === 1 ? "The sign is" : "The signs are"} that ${list(signs)}.` : ""} ${facts} Arbitrage bots and market makers also trade both ways, so the ${found ? "sold-back share is an upper limit" : "figures are a first look"} and not proof.`,
  };
}
