// Contracts known by name, each checked against its verified source on Sourcify.
const MIXERS = {
  "0x12d66f87a04a9e220743712ce6d9bb1b5616b8fc": "Tornado Cash 0.1 ETH pool", "0x47ce0c6ed5b0ce3d3a51fdb1c52dc66a7c3c2936": "Tornado Cash 1 ETH pool", "0x910cbd523d972eb0a6f4cae4618ad62622b39dbf": "Tornado Cash 10 ETH pool",
  "0xa160cdab225685da1d56aa342ad8841c3b53f291": "Tornado Cash 100 ETH pool", "0xd90e2f925da726b50c4ed8d0fb90ad053324f31b": "Tornado Cash router", "0x722122df12d4e14e13ac3b6895a86e84145b6967": "Tornado Cash proxy", "0x0d5550d52428e7e3175bfc9550207e4ad3859b17": "Tornado Cash router",
};
const KNOWN = {
  "0x000000000022d473030f116ddee9f6b43ac78ba3": "Uniswap Permit2", "0x7a250d5630b4cf539739df2c5dacb4c659f2488d": "Uniswap V2 router", "0xe592427a0aece92de3edee1f18e0157c05861564": "Uniswap V3 router", "0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45": "Uniswap swap router",
  "0x66a9893cc07d91d95644aedd05d03f95e1dba8af": "Uniswap universal router", "0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad": "Uniswap universal router", "0x6ff5693b99212da76ad316178a184ab56d299b43": "Uniswap universal router", "0x2626664c2603336e57b271c5c0b26f421741e481": "Uniswap swap router",
  "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2": "Aave V3 pool", "0x794a61358d6845594f94dc1db02a252b5b4814ad": "Aave V3 pool", "0xa238dd80c259a72e81d7e4664a9801593f98d1c5": "Aave V3 pool", "0xc3d688b66703497daa19211eedff47f25384cdc3": "Compound V3 USDC market",
  "0x00000000219ab540356cbb839cbe05303d7705fa": "Ethereum staking deposit contract", "0x0000000000001ff3684f28c67538d4d072c22734": "0x allowance holder", "0x0000000071727de22e5e9d8baf0edac6f37da032": "ERC-4337 EntryPoint",
  "0x9008d19f58aabd9ed0d60971565aa8510560ab41": "CoW Protocol settlement", "0xc92e8bdf79f0507f65a392b0ab4667716bfe0110": "CoW Protocol vault relayer",
  "0x1111111254eeb25477b68fb85ed929f73a960582": "1inch router", "0x111111125421ca6dc452d289314280a0f8842a65": "1inch router", "0xdef1c0ded9bec7f1a1670819833240f027b25eff": "0x exchange", "0x6131b5fae19ea4f9d964eac0408e4408b66337b5": "KyberSwap router",
  "0x0000000000000068f116a894984e2db1123eb395": "OpenSea Seaport", "0x00000000000000adc04c56bf30ac9d3c0aaf14dc": "OpenSea Seaport", "0xbebc44782c7db0a1a60cb6fe97d0b483032ff1c7": "Curve 3pool", "0xba12222222228d8ba445958a75a0704d566bf2c8": "Balancer vault", "0x10ed43c718714eb63d5aa57b78b54704e256024e": "PancakeSwap router",
};
const own = (list, address) => (Object.hasOwn(list, address) ? list[address] : null);
export const mixer = (address) => own(MIXERS, address);
export const known = (address) => own(KNOWN, address);
