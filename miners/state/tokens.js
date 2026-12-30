import { CHAINS } from "../chain/chains.js";

// Contracts of well-known tokens on chains where the shared list has none.
const MORE = {
  base: { DAI: "0x50c5725949a6f0c72e6c4a641f24049a917db0cb", LINK: "0x88fb150bdc53a65fe94dea0c9ba0a6daf8c6e196" },
  arbitrum: { DAI: "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1", LINK: "0xf97f4df75117a78c1a5a0dbb814af92458539fb4", WBTC: "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f", UNI: "0xfa7f8980b0f1e64a2062791cc3b0871572f1f7f0", AAVE: "0xba5ddd1f9d7f570dc94a51479a000e3bce967196" },
  optimism: { DAI: "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1", LINK: "0x350a791bfc2c21f9ed5d10980dad2e2638ffa7f6", WBTC: "0x68f180fcce6836688e9084f035309e29bf0a2095" },
  polygon: { DAI: "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063", LINK: "0x53e0bca35ec356bd5dddfebbd1fc0fd03fabad39", WBTC: "0x1bfd67037b42cf73acf2047067bd4f2c47d9bfd6", UNI: "0xb33eaad8d922b1083446dc23f610c2567fb5180f", AAVE: "0xd6df932a45c0f255f85145f286ea0b292b21c90b" },
  bsc: { DAI: "0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3", LINK: "0xf8a0bf9cf54bb92f17374d9e9a321e6a111a51bd" },
};
export const tokensOn = (key) => ({ ...MORE[key], ...CHAINS[key].tokens });
export const SYMBOLS = [...new Set(Object.keys(CHAINS).flatMap((key) => Object.keys(tokensOn(key))))];
