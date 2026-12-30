import { badInput } from "../../lib/errors.js";
import { namedChain } from "../risk/onchain.js";
import { known, mixer } from "../risk/places.js";
import { otherChain } from "../chain/others.js";
import { readBitcoin, readEvm, readSolana, readTron } from "./moves.js";

const HEX = /(?<![0-9a-zA-Z])(?:0x)?[0-9a-f]{64}(?![0-9a-zA-Z])/i;
const SIGNATURE = /(?<![0-9a-zA-Z])[1-9A-HJ-NP-Za-km-z]{80,90}(?![0-9a-zA-Z])/;
const ADDRESS = /(?<![0-9a-zA-Z])(?:0x[0-9a-fA-F]{40}|bc1[02-9ac-hj-np-z]{11,71}|T[1-9A-HJ-NP-Za-km-z]{33}|[1-9A-HJ-NP-Za-km-z]{25,44})(?![0-9a-zA-Z])/g;
const SHORT = /(?<![0-9a-zA-Z])(0x[0-9a-fA-F]{3,12})(?:\.{2,3}|…)([0-9a-fA-F]{3,12})(?![0-9a-zA-Z])/g;
const COINS = "ETH|WETH|BTC|WBTC|USDT|USDC|DAI|BNB|MATIC|POL|AVAX|SOL|TRX|XDAI|LINK|UNI|SHIB|PEPE|ARB|OP|AAVE|PYUSD|CBBTC|STETH|LDO|ENS|CAKE|ether|bitcoins?|tether|usd coin|sats?|satoshis?|gwei|wei";
const AMOUNT = new RegExp(`(?<![\\w.])\\$?(\\d[\\d,]*(?:\\.\\d+)?)\\s*(k|m|thousand|million)?\\s*(?:of )?(${COINS})\\b`, "i");
const TOKENS = { ether: "ETH", bitcoin: "BTC", bitcoins: "BTC", tether: "USDT", "usd coin": "USDC", matic: "POL" };
const same = (a, b) => (a?.startsWith("0x") || b?.startsWith("0x") ? a?.toLowerCase() === b?.toLowerCase() : a === b);
const ticker = (text) => String(text ?? "").toUpperCase().replace("₮", "T").replace(/^WRAPPED /, "W").replace(/(?:\.E|0)$/, "");
const comma = (text) => { const [whole, part] = String(text).split("."); return `${Number(whole).toLocaleString("en-US")}${part ? `.${part}` : ""}`; };
const minute = (iso) => `${iso.slice(0, 16).replace("T", " ")} UTC`;

// What the request says should have moved.
export function claimed(text, hash) {
  const bare = text.replace(hash ?? "\u0000", " ");
  const amount = bare.match(AMOUNT);
  const unit = amount?.[3].toLowerCase();
  let value = amount ? Number(amount[1].replaceAll(",", "")) * ({ k: 1e3, thousand: 1e3, m: 1e6, million: 1e6 }[amount[2]?.toLowerCase()] ?? 1) : null;
  let token = amount ? TOKENS[unit] ?? unit.toUpperCase() : bare.match(new RegExp(`\\b(${COINS})\\b(?! (?:mainnet|network|chain|tx|transaction))`, "i"))?.[1].toUpperCase() ?? null;
  if (/^sat/i.test(unit ?? "")) [value, token] = [value / 1e8, "BTC"];
  if (/^g?wei$/i.test(unit ?? "")) [value, token] = [value / (unit === "wei" ? 1e18 : 1e9), "ETH"];
  const places = [...bare.matchAll(ADDRESS)].map(({ 0: address, index }) => ({ address, before: bare.slice(Math.max(0, index - 40), index) })).filter(({ address }) => address.startsWith("0x") || /\d/.test(address));
  const clipped = [...bare.matchAll(SHORT)].map(({ 1: start, 2: end, index }) => ({ address: null, start: start.toLowerCase(), end: end.toLowerCase(), before: bare.slice(Math.max(0, index - 40), index) }));
  const role = (pattern) => [...places, ...clipped].find(({ before }) => pattern.test(before)) ?? null;
  const to = role(/\b(?:to|pay|paid|reach(?:ed)?|recipient|receiver|received by|into|beneficiary|payee|destination)(?:[\s:=]|address|wallet|is|the|a|an|account|_)*$/i);
  const from = role(/\b(?:from|sender|sent by|payer|source)(?:[\s:=]|address|wallet|is|the|a|an|account|_)*$/i);
  const [left] = [...places, ...clipped].filter((one) => one !== to && one !== from);
  // How far the stated figure is rounded: 0.63 is good to half of 0.01.
  const digits = amount && !amount[2] ? amount[1].split(".")[1]?.length ?? 0 : 0;
  return { value, token, to, from, any: left ?? null, slack: digits >= 2 && value === Number(amount[1].replaceAll(",", "")) ? 0.5 * 10 ** -digits : 0 };
}
const hits = (claim, address) => (claim.address ? same(claim.address, address) : address?.toLowerCase().startsWith(claim.start) && address.toLowerCase().endsWith(claim.end));
const label = (claim) => claim.address ?? `${claim.start}...${claim.end}`;
const named = (address) => { const name = known(address) ?? mixer(address); return name ? `${address} (${name})` : address; };
const say = ({ amount, token, from, to }) => `${amount === null ? "an amount of" : comma(amount)} ${token} from ${named(from)} to ${named(to)}`;
const close = (a, b, slack = 0) => Math.abs(a - b) <= Math.max(1e-9, Math.abs(b) * 1e-6, Math.min(slack, Math.abs(b) * 0.01)) || String(a) === String(b);

// The move that fits the claims best, and each claim that nothing on the chain bears out.
export function match(found, claim) {
  const score = (move) => (claim.token && ticker(move.token) === ticker(claim.token) ? 2 : 0) + (claim.value !== null && move.amount !== null && close(Number(move.amount), claim.value, claim.slack) ? 4 : 0) + (claim.to && hits(claim.to, move.to) ? 3 : 0) + (claim.from && (hits(claim.from, move.from) || found.senders?.some((one) => hits(claim.from, one))) ? 2 : 0) + (claim.any && (hits(claim.any, move.to) || hits(claim.any, move.from)) ? 2 : 0) - (move.change ? 1 : 0);
  const best = [...found.moves].map((move, i) => ({ move, points: score(move) - i * 1e-4 })).sort((a, b) => b.points - a.points)[0]?.move ?? null;
  const wrong = [];
  if (best) {
    if (claim.token && ticker(best.token) !== ticker(claim.token)) wrong.push(`it moved ${best.token}, not ${claim.token}`);
    else if (claim.value !== null && best.amount !== null && !close(Number(best.amount), claim.value, claim.slack)) wrong.push(`the amount is ${comma(best.amount)} ${best.token}, not ${comma(claim.value)}`);
    if (claim.to && !hits(claim.to, best.to)) wrong.push(`the recipient is ${best.to}, not ${label(claim.to)}`);
    if (claim.from && !hits(claim.from, best.from) && !hits(claim.from, found.from) && !found.senders?.some((one) => hits(claim.from, one))) wrong.push(`the sender is ${best.from}, not ${label(claim.from)}`);
    if (claim.any && !found.moves.some((move) => hits(claim.any, move.to) || hits(claim.any, move.from)) && !hits(claim.any, found.from) && !hits(claim.any, found.to)) wrong.push(`${label(claim.any)} takes no part in it`);
  }
  return { best, wrong };
}

const SETTLED = { Bitcoin: 6, Tron: 19, Ethereum: 64 };
function finality({ chain, confirmations }) {
  if (!confirmations) return "";
  const needed = SETTLED[chain];
  return ` It has ${confirmations.toLocaleString("en-US")} ${confirmations === 1 ? "confirmation" : "confirmations"}${needed ? confirmations >= needed ? ", so it is final" : `, and ${needed} is the usual mark for final` : ""}.`;
}

const TOPICS = [
  [/\bconfirmations?\b|\bfinal(?:ity|ised|ized)?\b/i, "A confirmation is a block added on top of the one that holds the transfer. Bitcoin payments are usually treated as final after 6 blocks, about an hour. Ethereum finalises in about 13 minutes, Tron after 19 blocks, and Solana in seconds. Large payments deserve the full wait."],
  [/\bpending\b|\bstuck\b|\bnot arrived\b|\bhasn'?t arrived\b|\bmissing\b|\b(?:isn'?t|not|never|hasn'?t|didn'?t)\b[^.?]*\b(?:in (?:my|the) wallet|arrive\w*|show\w*|credited|received?|come|landed)\b|\bwhere is my\b/i, "Look the transaction hash up on the right chain first. If it is pending, the fee was probably too low, and the sender can replace it with a higher one. If it is confirmed, check the recipient address, the chain and the token contract. An exchange may also hold a deposit until enough blocks pass or until a memo is given."],
  [/\brevers\w+|\bcancel\w*|\brefund\w*|\brecover\w*|\bundo\b|\bwrong (?:address|network|chain)\b/i, "A confirmed crypto transfer can't be reversed. Only the holder of the receiving wallet can send it back. If it went to an exchange, contact its support with the hash. Coins sent to your own address on another EVM chain are usually still reachable with the same key. Anyone who promises to recover funds for a fee is almost always a scammer."],
  [/\bfake\b|\bspoof\w*|\bflash usdt\b|\bpoison\w*|\bdust\w*|\bscreenshot\b/i, "Don't trust a screenshot or an explorer link that someone sends. Look the hash up yourself, then check that the token's contract is the real one, that the recipient is your full address and that the status is success. Fake tokens can carry the name USDT, and address poisoning uses look-alike addresses and transfers of zero."],
  [/\b(?:verif\w+|check|prove|proof|confirm|track)\b/i, "To verify a transfer, look up its hash on the chain it was sent on and check five things: the status is success, the recipient is the full address you expect, the token contract is the genuine one, the amount matches after decimals, and it has enough confirmations. A hash alone proves nothing until those agree."],
  [/\bfees?\b|\bgas\b/i, "The network fee is paid in the chain's own coin, such as ETH, TRX or SOL, and is separate from the amount sent. A token transfer costs more gas than a plain one, and a failed transaction still pays its fee. An exchange may also take its own withdrawal fee from the amount."],
];

export async function verifyTransfer({ transfer, question = "" }) {
  const text = question.includes(transfer) ? question : `${question}\n${transfer}`.trim();
  const signature = text.match(SIGNATURE)?.[0] ?? null;
  const hash = signature ? null : text.match(HEX)?.[0] ?? null;
  const claim = claimed(text, signature ?? hash);
  const base = { verified: null, status: null, chain: null, from: claim.from?.address ?? null, to: claim.to?.address ?? null, amount: claim.value, token: claim.token };
  if (!signature && !hash) {
    if (claim.value === null && !claim.to && !claim.from && !claim.any) {
      const topic = TOPICS.find(([pattern]) => pattern.test(text));
      if (topic) return { answer: topic[1] };
      throw badInput("Send the transaction hash, with the sender, recipient, token and amount you expect.");
    }
    return { ...base, status: "no_hash", answer: `I can't confirm that transfer without its transaction hash${claim.value === null ? "" : `: ${comma(claim.value)} ${claim.token}${claim.to ? ` to ${label(claim.to)}` : ""} is only a claim until the chain shows it`}. Ask the sender for the hash and the chain, and I'll check the status, recipient, token contract and amount. Don't release anything on a screenshot.` };
  }
  const other = otherChain(text);
  const evm = namedChain(text.replace(new RegExp(COINS, "gi"), " "));
  let found = null;
  if (signature) found = await readSolana(signature);
  else {
    const plain = hash.toLowerCase().replace(/^0x/, "");
    const tries = hash.startsWith("0x") || (evm && !other) ? [() => readEvm(`0x${plain}`, text), () => readTron(plain)] : other === "tron" || /\btrc/i.test(text) ? [() => readTron(plain), () => readBitcoin(plain), () => readEvm(`0x${plain}`, text)] : [() => readBitcoin(plain), () => readTron(plain), () => readEvm(`0x${plain}`, text)];
    let broke = null;
    for (const attempt of tries) { try { found = await attempt(); } catch (error) { broke ??= error; } if (found) break; }
    if (!found && broke) throw broke;
  }
  if (!found) return { ...base, verified: false, status: "not_found", tx_hash: signature ?? hash, answer: `No. I found no transaction with that hash on ${signature ? "Solana" : "Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Smart Chain, Avalanche, Gnosis, Bitcoin or Tron"}, so it proves no payment. Check that the hash is complete and which chain it was sent on.` };
  const { best, wrong } = match(found, claim);
  const claims = claim.value !== null || claim.to || claim.from || claim.any || claim.token;
  const asked = evm && found.chain !== evm.name && !other ? `it is on ${found.chain}, not ${evm.name}` : other && !found.chain.toLowerCase().startsWith(other) && !claim.token ? `it is on ${found.chain}` : null;
  if (asked) wrong.push(asked);
  const good = found.status === "confirmed" && best && wrong.length === 0 && !best.fake;
  const rest = found.moves.filter((move) => move !== best && !move.change).length;
  const when = found.time ? ` on ${minute(found.time)}` : "";
  const place = `${found.chain}${found.block ? ` in block ${found.block}` : ""}${when}`;
  const fake = best?.fake ? ` The token calls itself ${best.token}, but its contract ${best.contract} is not the genuine one on ${found.chain}, so treat it as fake.` : "";
  const states = {
    failed: `No. The transaction is on ${place}, but it failed, so nothing moved except the fee.`,
    pending: `Not yet. The transaction is known on ${found.chain} but isn't in a block, so it can still fail or be replaced.${best ? ` It would move ${say(best)}.` : ""}`,
    confirmed: !best ? `The transaction succeeded on ${place}, but it moved no coins or tokens that its records show. ${found.to ? `It called ${named(found.to)}.` : ""}`.trim() : good ? `Yes, the transfer is confirmed: ${say(best)}, on ${place}.` : `No, the transfer doesn't match${wrong.length ? `: ${wrong.join(", and ")}` : ""}. The chain shows ${say(best)}, on ${place}.`,
  };
  return {
    verified: found.status === "pending" ? null : Boolean(good), status: found.status, chain: found.chain, tx_hash: signature ?? hash, from: best?.from ?? found.from, to: best?.to ?? found.to, amount: best?.amount ? Number(best.amount) : null, token: best?.token ?? null, token_contract: best?.contract ?? null, block_number: found.block, confirmations: found.confirmations, timestamp: found.time, mismatches: wrong,
    transfers: found.moves.slice(0, 8).map((move) => `${move.amount ?? "?"} ${move.token} to ${move.to}`),
    answer: `${states[found.status]}${fake}${found.status === "confirmed" ? finality(found) : ""}${rest > 0 && best ? ` The same transaction holds ${rest} other ${rest === 1 ? "transfer" : "transfers"}.` : ""}${good && !claims ? " Check that the recipient and the amount are the ones you expect." : ""}`,
  };
}
