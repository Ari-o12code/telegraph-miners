// Return policies as the shops publish them and as shopping guides listed them in December 2026.
// name ; words that name it ; days (0: no limit) ; shorter or longer windows by kind of goods ; longer for members ; conditions ; cost ; holiday: bought from, bought to, last day
const ROWS = `
Amazon;amazon(?!\\.?(?: ?co)?\\.? ?uk\\b);30;apple 15,mattress 100,baby 90,kindle 7;;original condition with all parts|marketplace sellers can set their own terms|groceries and hazardous items can't come back;Free at drop-off points such as Whole Foods, Kohl's and Staples, while some UPS returns cost $1;2026-11-01 2026-12-31 2027-01-31
Walmart;walmart;90;electronics 30,phone 14,appliance 2,plants 365;;original packaging where possible|without a receipt you need photo ID and get a gift card|marketplace sellers can set their own terms;Free in store and by mail;2026-10-01 2026-12-31 2027-01-31
Target;target(?! (?:date|audience|customer));90;electronics 30,apple 15,phone 14,own brand 365,registry 365;30 more days with a Target Circle Card;new and unopened for a full refund|opened films, music and games are exchange only|without a receipt refunds are limited and need ID;Free by mail and in store, though opened phones can carry a $35 fee;2026-11-01 2026-12-24 2027-01-24
Costco;costco;0;electronics 90,appliance 90;;members only|no receipt needed because purchases are on the membership|alcohol, cigarettes, precious metals and custom orders can't come back;No restocking fee;
Sam's Club;sam'?s club;0;electronics 90,phone 14;;members only|looked up by membership;Free;
BJ's Wholesale Club;\\bbj'?s\\b;365;electronics 90,appliance 30;;members only|receipt or membership lookup;Free in club;
Best Buy;best ?buy;15;phone 14,major appliance 15;60 days for Plus and Total members;like new with everything in the box|receipt and photo ID;$45 for opened phones and tablets that need activation, and 15% on drones, cameras, projectors and special orders;2026-10-31 2026-12-31 2027-01-15
Apple;\\bapple(?: store)?\\b(?!s| pie| juice);14;;;original condition with all parts|proof of purchase|opened software and gift cards can't come back;No restocking fee, with free returns;2026-11-12 2026-12-25 2027-01-08
Home Depot;home ?depot;90;electronics 30,furniture 30,appliance 2,plants 365,paint 30;365 days with a Home Depot credit card;new and unused|without a receipt you need ID and get store credit;Free in store, with 15% on special orders;
Lowe's;lowe'?s;90;appliance 2,plants 365,power equipment 30;365 days with an Advantage card;new and unused with proof of purchase;Free in store;
IKEA;ikea;365;opened 180,mattress 90;;proof of purchase|unopened for the full 365 days|plants, cut fabric and custom worktops can't come back;No restocking fee, but you bring it back or pay for collection;
Nordstrom Rack;nordstrom rack;30;;;tags attached and unworn|receipt for a full refund;Free in store;
Nordstrom;nordstrom;0;;;handled case by case|special-occasion clothes need tags attached;Free by mail and in store;
Macy's;macy'?s;30;last act 0x,mattress 60,furniture 3;;original condition with tags|Last Act items are final sale;Free in store, and $9.99 by mail unless you join Star Rewards;2026-10-06 2026-12-31 2027-01-31
Kohl's;kohl'?s;90;electronics 30,sephora 30,watch 30,registry 365;120 days with a Kohl's Card;no receipt needed if the purchase can be looked up|otherwise store credit at the lowest recent price;Free in store, and you pay to mail it;2026-10-05 2026-12-31 2027-01-31
Bloomingdale's;bloomingdale'?s;90;final offer 30;;b-tag attached and unworn|store credit without a receipt;Free by mail and in store;
Dillard's;dillard'?s;30;;;proof of purchase|clearance and personalised items are final;$9.95 for the mail label;
Neiman Marcus;neiman marcus;30;;;original condition with tags|altered or monogrammed items can't come back;Free in store;
Saks Fifth Avenue;\\bsaks\\b;30;;;unworn with tags and proof of purchase;A fee applies by mail after 14 days;2026-11-01 2026-12-24 2027-01-15
Belk;\\bbelk\\b;30;;;receipt for a full refund|otherwise the lowest sale price as a gift card;About $12.95 by mail;
JCPenney;j\\.? ?c\\.? ?penney;60;;;receipt for a full refund;Free in store, with a charge by mail and 15% on furniture;
TJ Maxx;t\\.? ?j\\.? ?maxx;30;;;unworn with tags|receipt, or store credit without one;Free in store, and $11.99 by mail;2026-10-05 2026-12-24 2027-01-25
Marshalls;marshall'?s;30;;;unworn with tags|receipt, or store credit without one;Free in store, and $11.99 by mail;2026-10-05 2026-12-24 2027-01-25
HomeGoods;home ?goods;30;;;receipt, or store credit without one;In store only;
Ross;\\bross\\b;30;;;receipt for a refund|store credit after 30 days;In store only;
Burlington;burlington;30;;;receipt|refund to the original payment;In store only;
Gap;\\bgap\\b(?! between);30;;;unwashed and unworn with tags|swimwear and final sale items are excluded;Free;2026-11-01 2026-12-31 2027-01-15
Old Navy;old navy;30;;;unwashed and unworn with tags|final sale items are excluded;Free;2026-11-01 2026-12-31 2027-01-15
Banana Republic;banana republic;30;;;unwashed and unworn with tags|final sale items are excluded;Free;2026-11-01 2026-12-31 2027-01-15
Athleta;athleta;60;;;proof of purchase|worn items are accepted if they didn't work for you;Free;
Nike;\\bnike\\b;60;;;worn shoes are accepted from members|customised items may be excluded;Free for members;
Adidas;adidas;30;;;unworn with tags and the order number;Free for members;
Foot Locker;foot ?locker;45;;;unworn in the original box with the receipt;Free in store, and $6.99 by mail;
JD Sports;jd sports;28;;;unworn with tags and proof of purchase;You pay to post it, and stores are free;2026-11-01 2026-12-31 2027-01-22
Lululemon;lulu ?lemon;30;;;unworn and unwashed with tags;Free;
Zara;\\bzara\\b(?! home);30;;;unworn with tags and a receipt|swimwear and underwear need the hygiene seal;$4.95 by post, free in store;
H&M;\\bh ?(?:&|and) ?m\\b;30;;;unworn with tags|swimwear and opened earrings can't come back;Free in store, with a small fee by post for non-members;2026-11-01 2026-12-16 2027-01-17
Uniqlo;uniqlo;30;;;unworn with tags|altered items and underwear can't come back;Free in store, and $7 by mail;
ASOS;\\basos\\b;28;;;original condition with tags|swimwear and underwear need the seal|gift voucher only from day 29 to 45;Free above a minimum kept, otherwise a fee;2026-11-16 2026-12-18 2027-01-18
Shein;shein;30;;;unworn with tags|bodysuits, underwear and jewellery can't come back;The first return on an order is free, then $7.99 by post;
Temu;\\btemu\\b;90;electronics 60;;unworn or unused|some items are marked non-returnable;The first return on each order is free;
Etsy;\\betsy\\b;30x;;;each seller sets the policy|custom items are often excluded|Etsy's Purchase Protection covers items that never come or aren't as described;The buyer usually pays;
eBay;\\be-?bay\\b;30;;;each seller sets 14, 30 or 60 days or no returns|the Money Back Guarantee gives 30 days from delivery when an item doesn't match its listing;The seller pays if it isn't as described;
Wayfair;wayfair;30;mattress 100;;unused in the original packaging|assembled, clearance and personalised items can't come back;You pay the return postage unless it came damaged;
Sephora;sephora;30;;;gently used products are accepted|store credit from day 31 to 60;Free by mail and in store;2026-10-31 2026-12-30 2027-01-31
Ulta Beauty;\\bulta\\b;60;;;used products are accepted with most of the product left|store credit without a receipt;You pay to mail it, and stores are free;2026-11-01 2026-12-31 2027-01-31
Bath & Body Works;bath (?:&|and) body works;90;;;receipt for a refund|used items are accepted if you aren't satisfied;Free in store;
Victoria's Secret;victoria'?s secret;30;;;unworn with tags|store credit after 30 days;Free in store;
American Eagle;american eagle|\\baerie\\b;30;;;receipt for a refund|store credit up to 60 days;Free in store, and $5 by mail;
Abercrombie & Fitch;abercrombie;30;;60 days for members;unworn with tags and a receipt;Free in store, and $7 by mail;
Hollister;hollister;30;;60 days for members;unworn with tags and a receipt;Free in store, and $7 by mail;
Urban Outfitters;urban outfitters;30;;;unworn with tags;$5 by mail, free in store;2026-11-16 2026-12-24 2027-01-31
Anthropologie;anthropologie;30;;;unworn with tags;A fee applies by mail;
Forever 21;forever ?21;30;;;unworn with tags|final sale items are excluded;Free in store;
J.Crew;j\\.? ?crew;30;;;unworn, unwashed and with tags;$7.50 by mail, free in store;
Levi's;levi'?s\\b;60;;;unworn with tags;$7.50 by mail, free in store;
Express;\\bexpress (?:store|clothing|return)|\\bexpress\\b(?= return);60;;;tag attached with a receipt;Free in store;
The North Face;north face;60;;;original condition with proof of purchase;Free;
Patagonia;patagonia;0;;;Ironclad Guarantee on every product|store credit after a year;$7 by mail, free in store;
L.L.Bean;l\\.? ?l\\.? ?bean;365;;;proof of purchase|items worn out or misused are excluded;$6.50 by mail, free in store;
REI;\\brei\\b;90;electronics 90;365 days for Co-op members;clean with proof of purchase;$7.99 by mail, free in store;
Dick's Sporting Goods;dick'?s sporting;90;electronics 30,bike 60;;new with tags|firearms and ammunition can't come back;Free in store;
Academy Sports;academy sports;60;;;receipt and original condition;Free in store;
Bass Pro Shops;bass pro|cabela'?s;60;;;receipt and original condition;Free in store;
Zappos;zappos;365;;;unworn in the original packaging;Free;
DSW;\\bdsw\\b;90;;;unworn with a receipt;Free in store, with a fee by mail for basic members;
Chewy;\\bchewy\\b;365;;;opened food is accepted|prescription items are case by case;Free;
Petco;petco;30;;;receipt|store credit from day 31 to 60;Free in store;
PetSmart;petsmart;60;;;receipt|store credit without one;Free in store;
CVS;\\bcvs\\b;60;;;receipt and ID|opened store-brand beauty products are accepted;Free in store;
Walgreens;walgreens;30;;;receipt for a refund|store credit without one;Free in store;
Dollar General;dollar general;30;;;unused with a receipt;Free in store;
Dollar Tree;dollar tree;30x;;;no refunds, exchanges only|unopened with a receipt;Free in store;
Family Dollar;family dollar;30;;;receipt|food is exchange only;Free in store;
Kroger;kroger;30;;;receipt|small gift card without one;Free in store;
Whole Foods;whole foods;90;;;receipt|groceries can come back if you aren't satisfied;Free in store;
Trader Joe's;trader joe'?s;0;;;anything you don't like, even opened;Free in store;
Aldi;\\baldi\\b;60;;;receipt|food you don't like is replaced and refunded;Free in store;
Meijer;meijer;90;;;receipt or account lookup;Free in store;
Staples;staples;30;electronics 14;;original packaging with a receipt|opened software can't come back;Free in store;2026-11-01 2026-12-24 2027-01-09
Office Depot;office ?depot|office ?max;30;electronics 14;;original packaging with a receipt;Free in store;
GameStop;game ?stop;15;pre-owned 7;;receipt|opened new games are exchange only;Free in store;
B&H Photo;\\bb ?(?:&|and) ?h\\b;30;;;unused in the original packaging|opened computers are final sale;You pay to post it;
Newegg;newegg;30;;;ask for a return number first|some items are replacement only;Up to 15% on opened items;
Micro Center;micro ?center;30;computer 15;;original packaging with a receipt;Free in store;
Samsung;samsung;15;;;original packaging;5% on opened items that aren't faulty;
Dell;\\bdell\\b;30;;;return number and original packaging;Up to 15% on opened items;2026-11-01 2026-12-31 2027-01-15
Google Store;google store;15;;;original packaging with all parts;Free;
Lego;\\blego\\b;90;;;unopened with a receipt;Free;
Hobby Lobby;hobby lobby;90;;;unused with a receipt;Free in store;
Michaels;michael'?s\\b;60;;;unused with a receipt;Free in store;
Menards;menards;90;;;unused with a receipt;Free in store;
Ace Hardware;ace hardware;30;;;unused with a receipt;Free in store;
Harbor Freight;harbor freight;90;;;unused with a receipt;Free in store;
Tractor Supply;tractor supply;30;;;unused with a receipt;Free in store;
AutoZone;auto ?zone;90;;;unused with a receipt|opened electrical parts can't come back;Free in store;
O'Reilly Auto Parts;o'?reilly;90;;;unused with a receipt;Free in store;
Williams-Sonoma;williams[- ]sonoma;30;;;unused with a receipt|personalised items can't come back;You pay to post it;
Pottery Barn;pottery barn;30;upholstery 7;;unused with a receipt|made-to-order and monogrammed items can't come back;You pay to post it;
West Elm;west elm;30;upholstery 7;;unused with a receipt|made-to-order items can't come back;You pay to post it;
Crate & Barrel;crate (?:&|and) barrel|\\bcb2\\b;90;furniture 30;;unused with proof of purchase|made-to-order items can't come back;You pay the delivery cost on furniture;
Guitar Center;guitar center;45;recording 14,vintage 3;;original condition with a receipt;Free in store;
Barnes & Noble;barnes (?:&|and) noble;30;nook 14;;original condition with a receipt;Free in store;
QVC;\\bqvc\\b;30;;;unused in the original packaging;The label fee is taken off the refund;2026-10-01 2026-12-31 2027-01-31
Warby Parker;warby parker;30;;;prescription glasses included;Free;
Casper;\\bcasper\\b;100x;;;mattresses on a 100-night trial;Free pick-up;
Carvana;carvana;7;;;a car, up to 400 miles;Free pick-up;
CarMax;carmax;10;;;a car, up to 1,500 miles;Free in store;
AT&T;\\bat ?& ?t\\b;14;;;like new with everything in the box;$55 restocking fee;
Verizon;verizon;30;;;like new with everything in the box;$50 restocking fee;
T-Mobile;t-?mobile;14;;;like new with everything in the box;Up to $70 restocking fee;
Amazon UK;amazon\\.?(?: ?co)?\\.? ?uk;30;;;original condition|marketplace sellers can set their own terms;Free for most items;2026-11-01 2026-12-25 2027-01-31;GB
John Lewis;john lewis;30;;;unused with proof of purchase|personalised items can't come back;Free;2026-10-01 2026-12-24 2027-01-23;GB
Argos;\\bargos\\b;30;;;unused in the original packaging with proof of purchase;Free in store;2026-09-23 2026-12-25 2027-01-31;GB
Currys;currys;30;opened 14;;unopened for the full time|request it first;Free;2026-10-28 2026-12-24 2027-01-23;GB
Marks & Spencer;marks (?:&|and) spencer|\\bm ?& ?s\\b;28;sale 14;;unworn with tags and proof of purchase;Free in store;2026-10-22 2026-12-24 2027-01-17;GB
Next;^\\W*next\\W*$|\\bnext (?:uk|plc|store|clothing|retail)|\\bnext\\b(?='s| return);28;;;unworn with tags and proof of purchase;£2.50 by courier, free in store;2026-10-23 2026-12-25 2027-01-05;GB
Boots;\\bboots(?: uk| pharmacy|\\b(?= return| policy|$));35;;;unopened with seals intact and proof of purchase;Free;2026-10-01 2026-12-24 2027-01-31;GB
B&Q;\\bb ?& ?q\\b;90;;;unused with proof of purchase;Free in store;;GB
Screwfix;screwfix;30;;;money-back guarantee with proof of purchase;Free in store;;GB
Schuh;\\bschuh\\b;365;;;unworn with proof of purchase;Free;;GB
TK Maxx;tk ?maxx;28;;;unworn with tags and a receipt|gift card after 28 days;Free in store;2026-09-29 2026-12-24 2027-01-24;GB
George at Asda;\\basda\\b;100;;;unworn with tags and proof of purchase;Free in store;;GB
Primark;primark;28;;;original receipt needed|unworn with tags|earrings, opened beauty items and underwear or swimwear without its hygiene seal can't come back|only in the country where it was bought;Free, in store only;2026-10-15 2026-12-25 2027-01-31;GB
Decathlon;decathlon;30;;up to 365 days for members in the UK;unused and clean in the original packaging|personalised items, food and safety gear such as helmets can't come back;Free for most items online in the US;
Mountain Warehouse;mountain warehouse;60;;;unused with proof of purchase;£2 by post, free in store;2026-10-22 2026-12-24 2027-01-31;GB
Boohoo;boohoo;28;;;unworn with tags;£1.99 a parcel;2026-10-29 2026-12-24 2027-01-05;GB
Farfetch;farfetch;14;;;unworn with tags;Free;
Net-a-Porter;net-?a-?porter;28;;;unworn with tags;Free;
Zalando;zalando;30;;;unworn with tags;Free in most countries;
Jumia;jumia;7;;;sealed or unused with tags|underwear, food and digital items can't come back;Free pick-up or drop-off;
Konga;\\bkonga\\b;7;;;unused in the original packaging;Depends on the reason;
Flipkart;flipkart;7;;;original condition with tags and box|the window differs by category, from 7 to 10 days;Free pick-up;
Myntra;myntra;14;;;unworn with tags;A small fee may apply;
AliExpress;ali ?express;15;;;unused in the original packaging|free returns only where the listing says so;Free with the Free Returns badge;`;

export const SHOPS = ROWS.trim().split("\n").map((row) => {
  const [name, said, days, kinds, member, conditions, cost, holiday, country = "US"] = row.split(";");
  const [first, last, until] = holiday ? holiday.split(" ") : [];
  return { name, said: new RegExp(said, "i"), days: Number.parseInt(days, 10), varies: /x$/.test(days), kinds: kinds ? kinds.split(",").map((one) => { const [, kind, count] = one.match(/^(.*) (\d+)x?$/); return { kind, days: Number(count) }; }) : [], member: member || null, conditions: conditions ? conditions.split("|") : [], cost, holiday: until ? { first, last, until } : null, country };
});

// Words that put goods into one of the kinds above.
export const KINDS = {
  electronics: /\b(?:electronics?|tvs?|televisions?|laptops?|computers?|pcs?|monitors?|tablets?|cameras?|headphones?|earbuds|consoles?|printers?|speakers?|drones?|smart ?watch\w*|playstation|xbox|projectors?|macbooks?|ipads?|airpods)\b/i,
  apple: /\b(?:iphones?|ipads?|macbooks?|airpods|apple watch\w*|apple (?:products?|items?|devices?)|beats)\b/i, phone: /\b(?:(?:cell|mobile|smart)?\s?phones?|smartphones?|iphones?)\b/i, appliance: /\b(?:appliances?|fridges?|refrigerators?|washing machines?|washers?|dryers?|dishwashers?|ovens?|freezers?|stoves?)\b/i, "major appliance": /\b(?:major appliances?|fridges?|refrigerators?|washing machines?|washers?|dryers?|dishwashers?)\b/i,
  mattress: /\bmattress\w*/i, furniture: /\b(?:furniture|sofas?|couch\w*|tables?|chairs?|desks?|wardrobes?|beds?)\b/i, upholstery: /\b(?:upholster\w*|sofas?|armchairs?)\b/i, plants: /\b(?:plants?|trees?|shrubs?|perennials?)\b/i, paint: /\bpaint\b/i, "power equipment": /\b(?:mowers?|generators?|chainsaws?|gas-powered|power equipment)\b/i, baby: /\bbaby\b/i, registry: /\bregistry\b/i, "own brand": /\b(?:own(?:ed)?[- ]brands?|store[- ]brands?|cat (?:&|and) jack|threshold|good (?:&|and) gather)\b/i, sephora: /\bsephora\b/i, watch: /\bwatch(?:es)?\b/i, opened: /\b(?:opened|assembled|used|out of the box)\b/i, "pre-owned": /\bpre-?owned|\bused\b/i, bike: /\bbikes?\b|\bbicycles?\b/i, computer: /\b(?:laptops?|computers?|pcs?|cpus?|processors?|motherboards?|graphics cards?|gpus?)\b/i, recording: /\b(?:recording|dj|keyboards?|synth\w*)\b/i, vintage: /\bvintage\b/i, nook: /\bnook\b/i, kindle: /\bkindle (?:e?books?|titles?)|\be-?books?\b/i, sale: /\bsale (?:items?|goods)\b/i, "final offer": /\bfinal offer\b/i, "last act": /\blast act\b/i,
};
