// Names that false links borrow: the name, whether it is also an everyday word, and the owner's own domains.
const ROWS = `
paypal||paypal.com paypal.me paypalobjects.com
google||google.com google.dev googleapis.com withgoogle.com goo.gle googleblog.com googleusercontent.com appspot.com google.org googlesource.com
gmail||gmail.com
youtube||youtube.com youtu.be
microsoft||microsoft.com microsoftonline.com office.com live.com windows.net azure.com visualstudio.com
office365||office.com
outlook|word|outlook.com live.com office.com
onedrive||live.com onedrive.com
sharepoint||sharepoint.com
apple|word|apple.com icloud.com
icloud||icloud.com apple.com
itunes||apple.com itunes.com
amazon|word|amazon.com amazon.co.uk amazon.de amazon.fr amazon.in amazon.ca amazon.it amazon.es amazon.co.jp amazonaws.com aws.dev
amazonaws||amazonaws.com
facebook||facebook.com fb.com fbcdn.net
instagram||instagram.com
whatsapp||whatsapp.com whatsapp.net wa.me
messenger|word|messenger.com
telegram|word|telegram.org t.me telegram.me
twitter||twitter.com x.com
tiktok||tiktok.com
linkedin||linkedin.com lnkd.in
snapchat||snapchat.com
discord|word|discord.com discord.gg discordapp.com
netflix||netflix.com
spotify||spotify.com
steam|word|steampowered.com steamcommunity.com
steamcommunity||steamcommunity.com
roblox||roblox.com
epicgames||epicgames.com
playstation||playstation.com sony.com
ebay||ebay.com ebay.co.uk ebay.de
walmart||walmart.com
aliexpress||aliexpress.com
alibaba||alibaba.com
shopify||shopify.com myshopify.com
airbnb||airbnb.com
dropbox||dropbox.com dropboxusercontent.com
docusign||docusign.com docusign.net
adobe||adobe.com
github||github.com github.io githubusercontent.com github.dev github.blog
gitlab||gitlab.com gitlab.io
cloudflare||cloudflare.com workers.dev pages.dev cloudflare-dns.com
wikipedia||wikipedia.org wikimedia.org
chase|word|chase.com
wellsfargo||wellsfargo.com
bankofamerica||bankofamerica.com bofa.com
citibank||citi.com citibank.com
capitalone||capitalone.com
americanexpress||americanexpress.com amex.com
hsbc||hsbc.com hsbc.co.uk
barclays||barclays.com barclays.co.uk
santander||santander.com santander.co.uk
lloydsbank||lloydsbank.com lloydsbank.co.uk
natwest||natwest.com
halifax|word|halifax.co.uk
revolut||revolut.com
mastercard||mastercard.com mastercard.us
visa|word|visa.com
stripe|word|stripe.com
venmo||venmo.com
zelle||zellepay.com zelle.com
westernunion||westernunion.com
moneygram||moneygram.com
wise|word|wise.com
cashapp||cash.app
coinbase||coinbase.com
binance||binance.com binance.us
kraken|word|kraken.com
metamask||metamask.io
trustwallet||trustwallet.com
ledger|word|ledger.com
trezor||trezor.io
opensea||opensea.io
uniswap||uniswap.org
pancakeswap||pancakeswap.finance
phantom|word|phantom.app phantom.com
etherscan||etherscan.io
blockchain|word|blockchain.com blockchain.info
bybit||bybit.com
kucoin||kucoin.com
okx||okx.com
dhl||dhl.com dhl.de
fedex||fedex.com
ups|word|ups.com
usps||usps.com
royalmail||royalmail.com
hermes|word|hermes.com
evri||evri.com
auspost||auspost.com.au
canadapost||canadapost.ca canadapost-postescanada.ca
irs||irs.gov
hmrc||gov.uk
verizon||verizon.com
tmobile||t-mobile.com
vodafone||vodafone.com vodafone.co.uk vodafone.de
att||att.com
comcast||comcast.com xfinity.com
xfinity||xfinity.com
yahoo||yahoo.com
aol||aol.com
norton|word|norton.com
mcafee||mcafee.com
booking|word|booking.com
gtbank||gtbank.com gtbank.com.ng
accessbank||accessbankplc.com
zenithbank||zenithbank.com
firstbank||firstbanknigeria.com
ubagroup||ubagroup.com
opay||opayweb.com opay.com opay.ng
palmpay||palmpay.com
moniepoint||moniepoint.com
kuda||kuda.com kudabank.com
kudabank||kuda.com kudabank.com
flutterwave||flutterwave.com
paystack||paystack.com
jumia||jumia.com jumia.com.ng
mtn||mtn.com mtn.ng mtnonline.com
airtel||airtel.com airtel.com.ng airtel.in
interswitch||interswitchgroup.com
`;

export const BRANDS = ROWS.trim().split("\n").map((row) => {
  const [name, everyday, domains] = row.split("|");
  return { name, everyday: everyday === "word", domains: domains.split(" ") };
});

// Hosts where anyone can put up a page, so the host's own name vouches for nothing.
export const OPEN_HOSTS = new Set("github.io gitlab.io vercel.app netlify.app pages.dev workers.dev web.app firebaseapp.com blogspot.com weebly.com wixsite.com wixstudio.com wordpress.com glitch.me herokuapp.com onrender.com surge.sh r2.dev amazonaws.com cloudfront.net azurewebsites.net myshopify.com square.site webflow.io framer.app framer.website carrd.co jimdosite.com godaddysites.com duckdns.org ngrok.io ngrok-free.app trycloudflare.com 000webhostapp.com replit.app repl.co appspot.com cprapid.com sites.google.com docs.google.com forms.gle".split(" "));

export const SHORTENERS = new Set("bit.ly tinyurl.com t.co goo.gl is.gd v.gd ow.ly buff.ly rebrand.ly cutt.ly rb.gy shorturl.at tiny.cc s.id t.ly bl.ink lnkd.in".split(" "));
