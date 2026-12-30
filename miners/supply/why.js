// Plain reasons a supply or a balance moves, by how the token works. Used when a question asks why or how.
const REBASING = { STETH: "Lido", EETH: "ether.fi", AMPL: "Ampleforth", OUSD: "Origin", OETH: "Origin", SOHM: "Olympus", GOHM: null, USDM: "Mountain Protocol" };
const GROWS_IN_VALUE = { WSTETH: "stETH", WEETH: "eETH", RETH: "ETH", CBETH: "ETH", SDAI: "DAI", SUSDS: "USDS", SUSDE: "USDe", WOETH: "OETH", GOHM: "OHM", WAMPL: "AMPL" };
const ISSUED = new Set(["USDT", "USDC", "PYUSD", "TUSD", "USDP", "FDUSD", "EURC", "GUSD", "RLUSD", "USD1"]);
const WRAPPED = { WETH: "ETH", WBTC: "BTC", CBBTC: "BTC", TBTC: "BTC", WBNB: "BNB", WPOL: "POL", WAVAX: "AVAX", LBTC: "BTC" };

const BALANCE = /\b(?:balances?|holdings?|wallet|amount (?:i|you|we) (?:hold|have))\b/i;
const rebase = (label, by) => /^AMPL$/i.test(label)
  ? "AMPL is a rebasing token. Once a day the protocol compares its price with a target and changes the supply for every wallet at the same rate. The contract stores each holder's fixed units and divides them by a rate that moves, so a balance grows or shrinks with no transfer, while the holder's share of the whole supply stays the same."
  : `${label} is a rebasing token${by ? ` from ${by}` : ""}. The contract stores each holder's shares, not a fixed balance, and works the balance out as shares times the total assets in the pool divided by all shares. When staking or yield rewards are reported, usually once a day, the pool grows, so every balance and totalSupply rise together with no Transfer to the holder. The number of shares doesn't change, and a loss such as slashing would lower balances the same way.`;

const TOPICS = [
  [/\b(?:circulating|float|unlocked)\b/i, () => "Total supply counts every token that has been created and not burned. Circulating supply leaves out those that can't trade freely, such as team, treasury, staking and vesting holdings, so it is lower, and it is an estimate because the contract doesn't record who is locked."],
  [/\b(?:max(?:imum)? supply|cap(?:ped)?|hard cap)\b/i, () => "Total supply is what exists now. Maximum supply is the most that can ever exist, and it only binds if the contract enforces it. A token whose owner can still mint has no firm maximum."],
  [/\bdecimals?\b|\braw (?:value|number|integer|units?)\b/i, () => "The contract returns the supply as a whole number of the smallest unit. Divide it by 10 to the power of the token's decimals to get tokens: 18 for most, 6 for USDC and USDT, 8 for WBTC."],
  [/\b(?:bridg\w*|other chains?|each chain|every chain|(?:across|different|multiple) chains?|per chain)\b/i, () => "Each chain has its own contract, which counts only the tokens on that chain. A bridge either locks tokens on one chain and mints copies on another, or burns on one and mints on the other, so adding the chains together can count locked tokens twice."],
  [/\b(?:flash ?(?:loan|mint)s?)\b/i, () => "A flash mint creates tokens and destroys them inside one transaction, so totalSupply can jump during the transaction and be back to normal by its end."],
  [/\b(?:mint(?:s|ed|ing)?|issu(?:e[sd]?|ing|ance)|inflat\w*|increas\w*|r[io]se[sn]?|rising|grow\w*|went up|goes up)\b/i, () => "Total supply rises only when the contract mints new tokens, for rewards, a new deposit or an owner's decision. A transfer between wallets never changes it."],
  [/\b(?:burn(?:s|t|ed|ing)?|redeem\w*|fall(?:s|ing)?|fell|drop\w*|decreas\w*|shr[iau]nk\w*|went down|goes down|deflat\w*)\b/i, () => "Total supply falls only when the contract's burn function destroys tokens. Sending tokens to a dead address takes them out of use but leaves totalSupply unchanged."],
];

export function whySupply(symbol, question) {
  const label = String(symbol ?? "");
  const key = label.toUpperCase();
  const about = [];
  if (Object.hasOwn(REBASING, key) && REBASING[key]) about.push(rebase(label, REBASING[key]));
  else if (/^a(?:Eth|Arb|Opt|Bas|Pol|Ava|Bnb)?[A-Z][A-Za-z]{2,}$/.test(label)) about.push(`${label} is an interest-bearing Aave token. The contract stores a scaled balance and multiplies it by an index that rises with interest, so balances and totalSupply grow with no transfer.`);
  else if (Object.hasOwn(GROWS_IN_VALUE, key)) about.push(`${label} does not rebase. A wallet's balance stays the same, and each token is worth more ${GROWS_IN_VALUE[key]} over time as rewards build up behind it. Its supply changes only when people wrap or unwrap.`);
  else if (Object.hasOwn(WRAPPED, key)) about.push(`${label} is ${WRAPPED[key]} in token form. New ${label} is minted when ${WRAPPED[key]} is deposited and burned when it is taken back out, so the supply follows deposits and withdrawals, one for one.`);
  else if (ISSUED.has(key)) about.push(`${label} has no fixed supply. The issuer mints tokens when customers pay in and burns them when they redeem, so the supply follows demand.`);
  const topic = TOPICS.find(([pattern]) => pattern.test(question));
  if (topic && !(about.length > 0 && BALANCE.test(question))) about.push(topic[1]());
  return about.join(" ") || null;
}

export const ETHER = "ETH has no fixed supply and no contract that reports it. New ETH is issued to validators for proposing and attesting blocks, and since August 2021 the base fee of every transaction is burned under EIP-1559. The supply falls while the burn is larger than the issuance, which happens when the network is busy and fees are high, and grows slowly when fees are low.";
