// Chainlink proof-of-reserve feeds: asset, chain, contract, decimals, heartbeat in seconds, unit, what it is, other names.
export const ROWS = `
WBTC|ethereum|0xa81FE04086865e63E12dD3776978E49DEEa2ea4e|8|86400|BTC|Wrapped Bitcoin|wrapped btc,0x2260fac5e5542a773aa44fbcfedf7c193bc2c599
cbBTC|ethereum|0xcBe87Dc0Cf9d807848a3E703B01A90B28eCFb2a7|8|86400|BTC|Coinbase Wrapped BTC|coinbase wrapped bitcoin,coinbase btc,coinbase bitcoin,0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf
TUSD|ethereum|0xBE456fd14720C3aCCc30A2013Bffd782c9Cb75D5|18|86400|USD|TrueUSD|true usd,0x0000000000085d4780b73119b644ae5ecd22b376
FBTC|ethereum|0x75A0d3264a949C2C920d7F25Df174af1FaF73399|8|86400|BTC|FBTC|function bitcoin,function btc,ignition fbtc,0xc96de26018a54d51c097160568752c4e3bd6c364
LBTC|ethereum|0x70c158c7731Da2C14BC84aEBa39A4FF703DDc7d2|8|86400|BTC|Lombard Staked BTC|lombard,lombard btc,lombard bitcoin,lombard staked bitcoin,0x8236a87084f8b84306f72007f36f2618a5634494
stETH|ethereum|0xAd410E655C0fE4741F573152592eeb766e686CE7|18|21600|ETH|Lido Staked Ether|lido,lido staked eth,staked ether,lido eth,0xae7ab96520de3a18e5e111b5eaab095312d7fe84
eETH|ethereum|0xC8cd82067eA907EA4af81b625d2bB653E21b5156|18|86400|ETH|ether.fi Staked ETH|ether fi,etherfi,ether.fi,0x35fa164735182de50811e8e2e824cfb9b6118ac2
swETH|ethereum|0x60cbE8D88EF519cF3C62414D76f50818D211fea1|18|86400|ETH|Swell ETH|swell,0xf951e335afb289353dc249e82926178eac7ded78
rswETH|ethereum|0x0c89c488e763AC2d69cB058CCAC7A8B283EE3DbA|18|86400|ETH|Swell Restaked ETH|restaked swell eth,0xfae103dc9cf190ed75350761e95403b7b8afa6c0
SolvBTC|ethereum|0xda9258AFc797Cd64d1b6FC651051224cdAB1B25E|18|86400|BTC|Solv BTC|solv,solv bitcoin,0x7a56e1c57c7475ccf742a1832b028f0456652f97
xSolvBTC|ethereum|0x461790bDAF5aeD3df6a88cB97Dec42DD0EFA73c0|18|86400|BTC|xSolvBTC|solvbtc.bbn,0xd9d920aa40f578ab794426f5c90f6c731d159def
uniBTC|ethereum|0xc590D9fb8eE78a0909dFF341ccf717000b7b7fF2|18|86400|BTC|Bedrock uniBTC|bedrock,bedrock btc,universal btc,0x004e9c3ef86bc1ca1f0bb5c7662861ee93350568
BGBTC|ethereum|0xADcc914F882965Ef1B2f1043522b3B81ED081491|8|86400|BTC|Bitget Wrapped BTC|bitget btc,bitget wrapped bitcoin
HBTC|ethereum|0x0A8cD0115B1EE87EbA5b8E06A9a15ED93e230f7a|18|259200|BTC|Huobi BTC|huobi bitcoin,0x0316eb71485b0ab14103307bf65a021042c6d380
svBTC|ethereum|0x7A7E971902993850D597d04DdBFc356550525AD3|18|86400|BTC|svBTC|
C1USD|ethereum|0xAFa801e508613be7CA88D2d0fDB3F84f4c1B0384|18|86400|USD|C1USD|
USDW|ethereum|0xe2c4E28D938aA42A5c5EDD5193f7BD2a972Bf7Bf|6|43200|USD|USDW|
KAU|ethereum|0xaB5Dd7DD7669072a1Ef27c0ba241120A27A1aeC3|18|86400|grams of gold|Kinesis Gold|kinesis gold
KAG|ethereum|0x3F0543aA057BcAeA152Fe9462Cb3ffaB305a6F8D|18|86400|ounces of silver|Kinesis Silver|kinesis silver
NXMTY|ethereum|0xCc72039A141c6e34a779eF93AEF5eB4C82A893c7|18|86400|WETH|Nexus Mutual's Enzyme vault|nexus weth,nexus mutual
FRNT|base|0xB93901c344325f89630C56458eD1dD27a76a2FCd|8|86400|USD|Frontier Stable Token|frontier,wyoming stable token,frontier stablecoin
USPC|base|0xE1F1011D0043392174bF95F0725130E870AbACaa|18|86400|USD|Coinshift USPC|coinshift
USDO|base|0x5218Ebeb96bD2bAFe21F9b143f5672552629ba79|18|86400|USD|OpenEden OpenDollar|openeden,open dollar,opendollar
ARKB|base|0xB366E8Efb9661323ff477CedF70f55F897D6cFeA|8|86400|BTC|ARK 21Shares Bitcoin ETF|ark 21shares,ark bitcoin etf
TETH|base|0x0b68ac37a1668DAaab1882543368E076C38C40e9|18|86400|ETH|21Shares Ethereum ETF|21shares ethereum,21shares eth etf
COPW|polygon|0x1d22c334621364F16f050076eE15Acd5eb8225Ce|6|86400|COP|COPW, a Colombian peso token|bancolombia,wenia
bNVDA|polygon|0x0fB2beD999da86Cb1Fdd97E746600A96141EeA09|8|86400|shares|Backed NVIDIA|backed nvidia
bCSPX|polygon|0x55e75d35c44A9EE1A5b05416640965EbcA4a8D33|8|86400|shares|Backed CSPX Core S&P 500|backed cspx,backed s&p 500
bIB01|polygon|0xad4395fc414Fc1575A7a38C20B0Bfdbdb09ee41A|8|86400|shares|Backed IB01 Treasury Bond|backed ib01
bIBTA|polygon|0x4517002fCD31062Ea38680dF9Ee37f29528C2707|8|86400|shares|Backed IBTA Treasury Bond|backed ibta
enzoBTC|bsc|0xEC5BF47f443d92b1BedF9058A472d91461e4F9b3|18|86400|BTC|Lorenzo enzoBTC|lorenzo,lorenzo btc
USDu|bsc|0x2577638066F86C235E2c93bcdE24D5BC849f337E|18|86400|USD|Unitas USDu|unitas
U|bsc|0xFa8e834DD2200923C706e6438d9030dB029B0c18|18|86400|USD|United Stables U|united stables
WBTC.e|avalanche|0xebEfEAA58636DF9B20a4fAd78Fad8759e6A20e87|8|86400|BTC|WBTC bridged to Avalanche|0x50b7545627a5162f82a992c33b87adc75187b218
WETH.e|avalanche|0xDDaf9290D057BfA12d7576e6dADC109421F31948|18|86400|ETH|WETH bridged to Avalanche|0x49d5c2bdffac6ce2bfdb6640f4f80f226bc10bab
USDC.e|avalanche|0x63769951E4cfDbDC653dD9BBde63D2Ce0746e5F2|6|86400|USDC|USDC bridged to Avalanche|0xa7d7079b0fead91f3e65f86e8915cb59c1a4c664
USDT.e|avalanche|0x94D8c2548018C27F1aa078A23C4158206bE1CC72|6|86400|USDT|USDT bridged to Avalanche|0xc7198437980c041c805a1edcba50c1ce5db95118
DAI.e|avalanche|0x976D7fAc81A49FA71EF20694a3C56B9eFB93c30B|18|86400|DAI|DAI bridged to Avalanche|0xd586e7f844cea2f87f50152665bcbc2c279d8d70
LINK.e|avalanche|0x943cEF1B112Ca9FD7EDaDC9A46477d3812a382b6|18|86400|LINK|LINK bridged to Avalanche|0x5947bb275c521040051d82396192181b413227a3
AAVE.e|avalanche|0x14C4c668E34c09E1FBA823aD5DB47F60aeBDD4F7|18|86400|AAVE|AAVE bridged to Avalanche|0x63a72806098bd3d9520cc43356dd78afe5d386d9
BTC.b|avalanche|0xaaac35A8E89aB5708B7310aBEe44796e09A9e104|8|86400|BTC|BTC bridged to Avalanche|btcb,0x152b9d0fdc40c096757f570a51e494bd4b943e50
`;
