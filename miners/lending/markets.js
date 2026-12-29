// Lending contracts by project and chain. Each asset's own symbol is checked on every read.
export const AAVE = {
  "aave-v3": {
    ethereum: "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2", base: "0xa238dd80c259a72e81d7e4664a9801593f98d1c5", arbitrum: "0x794a61358d6845594f94dc1db02a252b5b4814ad", optimism: "0x794a61358d6845594f94dc1db02a252b5b4814ad",
    polygon: "0x794a61358d6845594f94dc1db02a252b5b4814ad", avalanche: "0x794a61358d6845594f94dc1db02a252b5b4814ad", bsc: "0x6807dc923806fe8fd134338eabca509979a7e0cb",
  },
  spark: { ethereum: "0xc13e21b648a5ee794902342038ff3adab66be987" },
};
export const COMPOUND = {
  ethereum: { USDC: "0xc3d688b66703497daa19211eedff47f25384cdc3", WETH: "0xa17581a9e3356d9a858b789d68b4d866e593ae94", USDT: "0x3afdc9bca9213a35503b077a6072f3d0d5ab0840" },
  base: { USDC: "0xb125e6687d4313864e53df431d5425969c15eb2f" },
  arbitrum: { USDC: "0x9c4ec768c28520b50860ea7a15bd7213a9ff58bf" },
  optimism: { USDC: "0x2e44e174f7d53f0212823acc11c01a11d58c5bcb" },
  polygon: { USDC: "0xf25212e676d1f7f89cd72ffee66158f541246445" },
};
// Polygon's Compound market still takes the bridged USDC.
export const COMPOUND_BASE = { polygon: { USDC: "0x2791bca1f2de4661ed88a30c99a7a9449aa84174" } };
// Savings contracts that hold one rate per second.
export const SAVINGS = {
  sky: { USDS: { to: "0xa3931d71877c0e7a3148cb7eb4463524fec27fbd", call: "0x03607ceb" } },
  makerdao: { DAI: { to: "0x197e90f9fad81970ba7976f33cbd77088e5d7cf7", call: "0x487bf082" } },
};
// Assets beyond those the chain miner already knows.
export const MORE = {
  polygon: { "USDC.E": "0x2791bca1f2de4661ed88a30c99a7a9449aa84174" }, arbitrum: { "USDC.E": "0xff970a61a04b1ca14834a43f5de4533ebddb5cc8" }, optimism: { "USDC.E": "0x7f5c764cbc14f9669b88837ca1490cca17c31607" },
  base: { EURC: "0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42" },
  ethereum: { GHO: "0x40d16fc0246ad3160ccc09b8d0d3a2cd28ae6c2f", USDS: "0xdc035d45d973e3ec169d2276ddab16f1e407384f", WSTETH: "0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0", CBBTC: "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf", USDE: "0x4c9edd5852cd905f086c759e8383e09bff1e68b3", WEETH: "0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee" },
};
