import { badInput, notCovered } from "../../lib/errors.js";
import { minute, readFeed } from "../../lib/feeds.js";
import { ROWS } from "./assets.js";
import { coverage } from "./figures.js";
import { stable, stableIn } from "./stable.js";

export const ASSETS = ROWS.trim().split("\n").map((row) => {
  const [asset, chain, proxy, decimals, heartbeat, unit, title, more] = row.split("|");
  return { asset, chain, proxy: proxy.toLowerCase(), decimals: Number(decimals), heartbeat: Number(heartbeat), unit, title, names: [asset, title, ...more.split(",")].map((name) => name.toLowerCase()).filter(Boolean) };
});
// These have no reserve feed of their own, only the copy bridged to Avalanche.
const BRIDGED = { usdc: "USDC.e", "usd coin": "USDC.e", usdt: "USDT.e", tether: "USDT.e", dai: "DAI.e", weth: "WETH.e", link: "LINK.e", aave: "AAVE.e" };
const WORDS = new Set(["u", "lido", "swell", "solv", "bedrock", "lorenzo", "frontier"]);

const byName = (name) => ASSETS.find(({ names }) => names.includes(name));
const bridged = (name) => (Object.hasOwn(BRIDGED, name) ? { ...ASSETS.find(({ asset }) => asset === BRIDGED[name]), insteadOf: name.length < 5 ? name.toUpperCase() : name } : null);

export function parseAsset(text) {
  const address = text.match(/0x[0-9a-f]{40}(?![0-9a-f])/i)?.[0].toLowerCase();
  if (address) {
    const found = byName(address) ?? ASSETS.find(({ proxy }) => proxy === address);
    if (!found) throw notCovered("No proof-of-reserve feed that I know covers that contract.");
    return found;
  }
  if (/0x[0-9a-f]{8,}/i.test(text)) throw badInput("asset must be a symbol, a name or a 0x address with 40 hex digits.");
  const whole = text.toLowerCase().replace(/[$?!"']/g, "").replace(/\s+/g, " ").trim();
  const exact = byName(whole) ?? bridged(whole);
  if (exact) return exact;
  const loose = ` ${whole.replace(/[^a-z0-9.& ]+/g, " ").replace(/\.(?= )/g, "").replace(/\.$/, "")} `;
  const pick = (names) => names.filter((name) => loose.includes(` ${name} `)).sort((a, b) => b.length - a.length)[0];
  const named = pick(ASSETS.flatMap(({ names }) => names).filter((name) => !WORDS.has(name))) ?? pick([...WORDS].filter((name) => name !== "u"));
  if (named) return byName(named);
  const other = pick(Object.keys(BRIDGED));
  if (other) return bridged(other);
  throw notCovered(`No proof-of-reserve feed that I know covers ${text.slice(0, 40)}.`);
}

const grouped = (value) => { const [whole, part = ""] = value.split("."); return whole.replace(/\B(?=(\d{3})+$)/g, ",") + (part ? `.${part.slice(0, 8).replace(/0+$/, "") || "0"}` : ""); };

// A reserve figure that the question states, to compare with the feed's.
function claimIn(question, unit) {
  const found = [...question.matchAll(/(?<![\w.])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(k|thousand|m|mn|million|bn?|billion)?(?![\w%])/gi)].map(([, digits, size]) => Number(digits.replaceAll(",", "")) * ({ k: 1e3, t: 1e3, m: 1e6, b: 1e9 }[size?.[0].toLowerCase()] ?? 1)).filter((value) => value >= 100 && !(value >= 1990 && value <= 2100));
  return found.length === 1 ? { value: found[0], unit } : null;
}

export async function reserve({ asset: text, question = "" }) {
  const worked = coverage(text, question || text);
  if (worked) return worked;
  const dollar = stableIn(text, question);
  if (dollar) return stable(dollar);
  const wanted = parseAsset(text);
  const { raw, value, updated, network, block } = await readFeed(wanted);
  const micro = wanted.decimals >= 6 ? raw / 10n ** BigInt(wanted.decimals - 6) : raw * 10n ** BigInt(6 - wanted.decimals);
  const only = wanted.insteadOf ? ` This covers only ${wanted.asset}, the copy bridged to Avalanche. ${wanted.insteadOf} itself has no feed that I know.` : "";
  const claim = question && claimIn(question, wanted.unit);
  const near = claim && Math.abs(claim.value / Number(value) - 1) <= 0.02;
  const lead = claim && /\b(?:is|are|does|do|has|have|did|verify|confirm|check|match|correct|true|claims?|states?|says?)\b/i.test(question) ? `${near ? "Yes, that figure holds." : `No, ${claim.value.toLocaleString("en-US")} is not the attested figure.`} ` : "";
  return {
    asset: wanted.asset, attested_reserve: Number(micro), reserve: value, unit: wanted.unit, block, updated_at: updated, network, feed: wanted.proxy,
    source: `Chainlink proof-of-reserve feed on ${network}`,
    answer: `${lead}The attested reserve behind ${wanted.asset} (${wanted.title}) is ${grouped(value)} ${wanted.unit}, or ${micro} micro-units. Chainlink's proof-of-reserve feed on ${network} (${wanted.proxy}) reported it at ${minute(updated)}, read at block ${block}.${only}`,
  };
}
