// Signs of wash trading in a list of trades: { wallet, kind, usd, at }.
const round = (value, places = 1) => Math.round(value * 10 ** places) / 10 ** places;

export function readTrades(trades) {
  const total = trades.reduce((sum, { usd }) => sum + usd, 0);
  const wallets = Object.values(Object.groupBy(trades, ({ wallet }) => wallet)).map((own) => {
    const side = (kind) => own.filter((one) => one.kind === kind).reduce((sum, { usd }) => sum + usd, 0);
    const [bought, sold] = [side("buy"), side("sell")];
    return { wallet: own[0].wallet, count: own.length, volume: bought + sold, back: 2 * Math.min(bought, sold), net: bought - sold };
  }).sort((a, b) => b.volume - a.volume);
  // Volume that a wallet bought and sold back again leaves it holding nothing new.
  const circular = wallets.filter(({ count, back, volume }) => count >= 4 && back >= volume * 0.9);
  const share = (part) => (total > 0 ? (part / total) * 100 : 0);
  const sizes = Object.values(Object.groupBy(trades.filter(({ usd }) => usd >= 1), ({ usd }) => usd.toPrecision(3))).map((same) => same.length).sort((a, b) => b - a);
  const gaps = trades.map(({ at }) => at).sort((a, b) => a - b).map((at, i, all) => (i ? at - all[i - 1] : null)).filter((gap) => gap !== null && gap > 0);
  const mean = gaps.reduce((sum, gap) => sum + gap, 0) / (gaps.length || 1);
  const spread = Math.sqrt(gaps.reduce((sum, gap) => sum + (gap - mean) ** 2, 0) / (gaps.length || 1));
  return {
    trades: trades.length, wallets: wallets.length, total_usd: round(total, 0), circular_pct: round(share(circular.reduce((sum, { back }) => sum + back, 0))), circular_wallets: circular.length,
    top_pct: round(share(wallets.slice(0, 5).reduce((sum, { volume }) => sum + volume, 0))), first_pct: round(share(wallets[0]?.volume ?? 0)), same_size_pct: trades.length >= 20 ? round(((sizes[0] ?? 0) / trades.length) * 100) : 0,
    steady: gaps.length >= 30 && spread / mean < 0.35, per_wallet: round(trades.length / (wallets.length || 1)), first: wallets[0]?.wallet ?? null,
  };
}

// Grade what was found. Each sign says what it is and how much it weighs.
export function grade(found, pool = {}) {
  const signs = [];
  const add = (weight, note) => signs.push({ weight, note });
  if (found) {
    if (found.circular_pct >= 50) add(0.55, `${found.circular_pct}% of the volume is ${found.circular_wallets} ${found.circular_wallets === 1 ? "wallet" : "wallets"} buying and selling back almost equal amounts`);
    else if (found.circular_pct >= 20) add(found.circular_wallets > 1 || pool.turnover >= 5 ? 0.3 : 0.15, `${found.circular_pct}% of the volume is ${found.circular_wallets} ${found.circular_wallets === 1 ? "wallet" : "wallets"} buying and selling back almost equal amounts`);
    if (found.trades >= 30 && found.top_pct >= 80) add(0.2, `five wallets make ${found.top_pct}% of the volume`);
    if (found.trades >= 30 && found.first_pct >= 50) add(0.15, `one wallet makes ${found.first_pct}% of the volume`);
    if (found.trades >= 40 && found.per_wallet >= 8) add(0.15, `${found.trades} trades come from only ${found.wallets} wallets`);
    if (found.same_size_pct >= 25) add(0.15, `${found.same_size_pct}% of the trades are the same size`);
    if (found.steady) add(0.15, "the trades come at nearly even intervals, as a script would send them");
  }
  if (pool.turnover >= 50) add(0.25, `the day's volume is ${round(pool.turnover, 0)} times the money in the pool`);
  else if (pool.turnover >= 15) add(0.1, `the day's volume is ${round(pool.turnover)} times the money in the pool`);
  const score = round(1 - signs.reduce((left, { weight }) => left * (1 - weight), 1), 2);
  return { score, verdict: score >= 0.6 ? "likely" : score >= 0.3 ? "suspicious" : "no_clear_sign", signs: signs.map(({ note }) => note) };
}

// Transfers of a collection: { from, to, piece, at }, oldest first.
export function readMoves(moves) {
  const owners = new Map();
  const ways = new Map();
  let returned = 0;
  for (const { from, to, piece } of moves) {
    const past = owners.get(piece) ?? new Set();
    past.add(from);
    if (past.has(to)) returned += 1;
    owners.set(piece, past);
    const key = [from, to].sort().join();
    ways.set(key, (ways.get(key) ?? new Set()).add(from));
  }
  const pairs = [...ways.values()].filter((sides) => sides.size === 2).length;
  return { moves: moves.length, pieces: owners.size, wallets: new Set(moves.flatMap(({ from, to }) => [from, to])).size, returned, returned_pct: moves.length ? round((returned / moves.length) * 100) : 0, pairs };
}
export function gradeCollection({ moves, returned, returned_pct: share, pairs, pieces }) {
  const signs = [];
  if (moves >= 10 && share >= 40) signs.push([0.65, `${share}% of the transfers send a piece back to someone who held it before`]);
  else if (moves >= 10 && share >= 15) signs.push([0.35, `${share}% of the transfers send a piece back to someone who held it before`]);
  if (pairs >= 5 && pairs * 4 >= returned && share >= 15) signs.push([0.2, `${pairs} pairs of wallets trade in both directions`]);
  if (moves >= 30 && moves / pieces >= 5) signs.push([0.2, `each piece changed hands ${round(moves / pieces)} times on average`]);
  const score = round(1 - signs.reduce((left, [weight]) => left * (1 - weight), 1), 2);
  return { score, verdict: score >= 0.6 ? "likely" : score >= 0.3 ? "suspicious" : "no_clear_sign", signs: signs.map(([, note]) => note) };
}

const WORDS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, a: 1, one: 1, single: 1 };
const DESCRIBED = [
  [0.65, "the same people or wallets trade back and forth with each other", /\b(?:back[- ]and[- ]forth|to each other|between (?:the same|themselves|each other|two|its own|his own|their own)|same (?:two |three |few |\w+ )?(?:wallets?|accounts?|addresses|traders?|people)|round[- ]?trips?|circular|(?:sold|sells?|sent|transferr?ed|pass\w*) it (?:straight |right )?back to|in a (?:loop|circle|ring)|returns? to (?:the )?(?:first|original|same|seller|creator)|(?:back|returned) to (?:the |its |their )?(?:first|original|same|seller|creator|owner|wallet)|A (?:to|->|→) B (?:to|->|→)|bought (?:it )?back|buys? (?:it )?back)\b/i],
  [0.65, "one owner stands on both sides of the trades", /\b(?:(?:one|a single|the same) (?:wallet|account|address|trader|person)\b[^.?]{0,24}\b(?:buy\w*|bought)\b[^.?]{0,12}\b(?:sell\w*|sold)|(?<!quot\w* (?:on )?)both sides(?! (?:of the (?:book|market)|all day))|(?:buy|sell)\w* (?:orders? )?and (?:a )?(?:matching|identical|equal|same[- ]size\w*) (?:buy|sell)|matching (?:buy|sell)|self[- ]?trad\w*|trad\w* with (?:himself|herself|themselves|itself|yourself)|own(?:s|ed)? both|same (?:owner|person|beneficial owner|entity|ip address|device)|controls? (?:both|all|the (?:two|other))|(?:linked|related|affiliated|connected|associated) (?:accounts?|wallets?|part(?:y|ies)|traders?|entities))\b/i],
  [0.6, "the wallets were funded from one source", /\b(?:funded (?:by|from) (?:the |a )?(?:same|single|one|common)|common fund\w*|same (?:funding )?source|same (?:funder|deposit address)|(?:seller|buyer|owner|trader) (?:had |has )?(?:funded|sent \S+(?: \S+)? to) (?:the |his |her |their )?(?:own )?(?:buyer|seller|other)|(?:buyer|seller)\S*(?: \w+){0,3} (?:funded|financed|paid for) by the (?:seller|buyer)|(?:buyer|seller)\S*(?: \w+){0,2} (?:got|received|took) (?:its|his|her|their|the)?\s?(?:\w+ ){0,2}from the (?:seller|buyer))\b/i],
  [0.3, "the trades leave nobody's holdings changed", /\b(?:no (?:net )?change in (?:ownership|holdings?|position)|net (?:position|change) (?:of |is |was |stays? )*(?:zero|flat|nil)|holdings? (?:never|don'?t|didn'?t) change|zero[- ]sum)\b/i],
  [0.35, "trade sizes or timing are too regular", /\b(?:identical (?:sizes?|amounts?)|same (?:sizes?|amounts?|price)|every (?:\w+ )?(?:seconds?|minutes?)|regular intervals?|exact(?:ly)? (?:the )?same|uniform)\b/i],
  [0.35, "volume is far above what the market's depth or holder count supports", /\b(?:volume (?:jump\w*|spik\w*|surg\w*|soar\w*)|times (?:the |its )?(?:liquidity|market cap|usual|normal)|thin (?:order ?books?|liquidity|depth)|(?:order ?books?|liquidity|depth) (?:is|was|are|stays?|remains?) (?:very |extremely )?(?:thin|empty|shallow)|few holders|only \w+ (?:holders|traders|wallets))\b/i],
  [0.2, "there is a reward for volume", /\b(?:rewards?|airdrop|incentive\w*|listing (?:requirement|fee)|trading (?:contest|competition)|rebates?|zero[- ]fee|points)\b/i],
];
const FAIR = [
  ["many independent traders take part", /\b(?:thousands|hundreds|many|\d{3,}|\d,\d{3}) (?:of )?(?:unique |different |independent |distinct |separate )?(?:traders|wallets|buyers|holders|participants|customers|users|people|accounts|counterpart(?:y|ies))\b/i],
  ["the parties are independent", /\b(?:unrelated|independent) (?:parties|traders|buyers|wallets|accounts)\b|\barm'?s[- ]length\b/i],
  ["there is news that explains the volume", /\b(?:after|following|on) (?:the |an? )?(?:news|earnings|listing|announcement|upgrade|partnership)\b/i],
  ["market making or arbitrage explains two-way trades", /\bmarket[- ]mak\w+|\barbitrag\w+|\bhedg\w+|\b(?:buys?|bought)\b[^.?]*\b(?:low\w*|cheap\w*)\b[^.?]*\bsells?\b[^.?]*\b(?:high\w*|another|other)\b|\bsells?\b[^.?]*\bon (?:another|a different|the other) (?:dex|exchange|venue|market)\b/i],
];

// The same judgement for a pattern told in words, with any share of volume that it states.
export function fromWords(text) {
  const hits = DESCRIBED.filter(([, , pattern]) => pattern.test(text));
  const calm = FAIR.filter(([, pattern]) => pattern.test(text)).map(([note]) => note);
  const facts = /\b(?:wallets?|accounts?|address(?:es)?|traders?|nfts?|trades?|volume|sold|bought|sells?|buys?|orders?|exchange)\b/i.test(text) && text.trim().split(/\s+/).length >= 9;
  const score = round(Math.max(0, (1 - hits.reduce((left, [weight]) => left * (1 - weight), 1)) - calm.length * 0.2), 2);
  const share = text.match(/(\d{1,3}(?:\.\d+)?)\s*%\s*(?:of\s+)?(?:the\s+|its\s+|all\s+|total\s+|daily\s+|24h\s+)*(?:trading\s+)?(?:volume|trades|turnover)/i) ?? text.match(/\b(?:volume|trades|turnover)\b(?:(?!\bwithin\b|\bdepth\b|\bbook\b)[^.%]){0,60}?(\d{1,3}(?:\.\d+)?)\s*%(?!\s*of (?:the )?(?:mid|price|spread))/i);
  const count = text.match(/(?<!\b[Oo]f (?:the |its |our )?)\b(\d+|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(?:times|trades|sales|swaps|transfers)\b/i);
  const times = count ? WORDS[count[1].toLowerCase()] ?? Number(count[1]) : null;
  const amount = "[$€£]\\s?(\\d[\\d,]*(?:\\.\\d+)?)\\s*(k|mn|m|bn|b|thousand|million|billion)?\\b";
  // "$90 million in daily volume" is read before "volume of $90 million".
  const money = (word) => { const found = text.match(new RegExp(`${amount}\\s+(?:in |of |a )?(?:[\\w-]+ ){0,2}(?:${word})`, "i")) ?? text.match(new RegExp(`(?:${word})(?: (?:of|is|was|at|reached|hit|only|just|around|about|holds?|has|had|shows?))*[ :]*${amount}`, "i")); return found ? Number(found[1].replaceAll(",", "").replace(/\.$/, "")) * ({ k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, mn: 1e6, bn: 1e9, b: 1e9, billion: 1e9 }[found[2]?.toLowerCase()] ?? 1) : null; };
  const [volume, depth] = [money("volume"), money("liquidity|tvl|pool|depth|order ?books?|bids? and asks?")];
  const turnover = volume && depth ? volume / depth : null;
  if (!facts || (!hits.length && !calm.length && !(turnover >= 15))) return null;
  const notes = [...hits.map(([, note]) => note), ...(times >= 5 ? [`it happened ${times} times`] : []), ...(turnover >= 15 ? [`volume is ${round(turnover)} times the liquidity`] : [])];
  const final = round(Math.min(0.97, 1 - (1 - score) * (times >= 5 && hits.length ? 0.7 : 1) * (turnover >= 1000 ? 0.35 : turnover >= 100 ? 0.5 : turnover >= 15 ? 0.7 : 1)), 2);
  return { score: final, verdict: final >= 0.6 ? "likely" : final >= 0.3 ? "suspicious" : "no_clear_sign", signs: notes, calm, share: share ? Number(share[1]) : null };
}
