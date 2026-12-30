// Fare rules as airlines and travel guides publish them, read in December 2026.
// airline ; words that name it ; fare ; words that name the fare ; change ; what changing costs ; refund ; what cancelling gives ; other terms
// change: 0 free, a number for the usual fee, no for not allowed, fee when it varies. refund: no, credit, fee or yes.
const ROWS = `
American Airlines;american(?: airlines)?\\b(?! express)|\\baadvantage;Basic Economy;basic;no;not allowed;no;non-refundable, though members can cancel some domestic trips for a trip credit less $99;no AAdvantage miles
American Airlines;;Main Cabin;main(?! plus)|\\beconomy\\b|standard;0;no change fee on trips that start in North America, plus any fare difference;credit;a trip credit, not cash;
American Airlines;;refundable fares;flexible|\\brefundable (?:fare|ticket|economy|main|cabin);0;no change fee;yes;refunded to the way you paid;
Delta;\\bdelta\\b;Main Basic (basic economy);basic;no;not allowed;no;non-refundable, though you can cancel for a partial eCredit after a charge of $99 to $199;no SkyMiles|seat given at check-in
Delta;;Main Classic;classic|main(?! basic)|\\beconomy\\b;0;no change fee on trips that start in the US or Canada, plus any fare difference;credit;an eCredit, not cash;
Delta;;refundable fares;\\brefundable (?:fare|ticket|economy|main|cabin)|main extra;0;no change fee;yes;refunded to the way you paid;
United;\\bunited(?: airlines)?\\b(?! (?:states|kingdom|arab|nigeria));Basic Economy;basic;no;not allowed, unless you pay to move up to standard Economy;no;non-refundable after the first 24 hours;no full-size carry-on on most domestic trips|fewer miles
United;;Economy;\\beconomy\\b|main|standard;0;no change fee within North America and the Caribbean or on trips from the US, plus any fare difference;credit;a future flight credit, not cash;
United;;refundable fares;\\brefundable (?:fare|ticket|economy|main|cabin)|flex;0;no change fee;yes;refunded to the way you paid;
Southwest;southwest;Basic;basic;no;only by paying to move up to a Choice fare;credit;a flight credit that lasts 6 months, if you cancel at least 10 minutes before departure;checked bags cost extra|seat given at check-in
Southwest;;Choice;\\bchoice\\b(?! (?:preferred|extra));0;no change fee, plus any fare difference;credit;a transferable flight credit that lasts 12 months;checked bags cost extra
Southwest;;Choice Preferred;preferred|anytime;0;no change fee, plus any fare difference;yes;refunded to the way you paid, if you cancel at least 10 minutes before departure;
Southwest;;Choice Extra;extra|business select;0;no change fee, plus any fare difference;yes;refunded to the way you paid, if you cancel at least 10 minutes before departure;two free checked bags
JetBlue;jet ?blue;Blue Basic;basic;100;$100 a person within the US, the Caribbean, Mexico and Central America, and $200 on other routes;fee;a travel credit less the same $100 or $200;
JetBlue;;Blue;\\bblue\\b(?! (?:basic|extra))|standard;0;no fee online, plus any fare difference;credit;a travel credit, not cash;
Alaska Airlines;alaska(?:n)?(?: air(?:lines)?)?\\b;Saver;saver|basic;no;not allowed;no;non-refundable, though cancelling at least 14 days ahead gives half back as credit;
Alaska Airlines;;Main;main|economy|standard;0;no change fee, plus any fare difference;credit;a travel credit, not cash;
Hawaiian Airlines;hawaiian;Main Cabin Basic;basic;no;not allowed;no;non-refundable;
Hawaiian Airlines;;Main Cabin;main|economy|standard;0;no change fee, plus any fare difference;credit;a travel credit, not cash;
Frontier;frontier;Basic fare;basic|economy|standard|discount;49;free 60 or more days ahead, $49 from 7 to 59 days and $79 within 6 days, plus any fare difference;fee;a credit less the same fee;
Spirit;\\bspirit\\b;any fare;.;49;free 60 or more days ahead, $49 from 7 to 59 days, $79 from 3 to 6 days and $99 within 2 days;fee;a credit less the same fee;
Allegiant;allegiant;any fare without Trip Flex;.;75;$75 a person for each flight up to 7 days ahead, and none after that;fee;a credit voucher less the same fee;Trip Flex allows one free change
Air Canada;air canada;Economy Basic;basic;no;not allowed, even for a fee;no;no refund and no credit;personal item only|seat given at check-in
Air Canada;;Economy Standard;standard|\\btango\\b;fee;a fee that depends on the route, plus any fare difference;no;non-refundable;
Air Canada;;Economy Flex;\\bflex\\b;fee;free on most routes, with a fee on some international ones, plus any fare difference;fee;refundable for a fee;one free checked bag
Air Canada;;Economy Comfort or Latitude;comfort|latitude;0;no change fee, plus any fare difference;yes;refunded in full;two free checked bags
WestJet;west ?jet;UltraBasic;ultra ?basic|basic;no;not allowed;no;non-refundable;personal item only on most routes
WestJet;;Econo;\\becono(?:my)?\\b|standard;fee;a fee that depends on the route and how late it is, plus any fare difference;fee;a travel bank credit less a fee;
WestJet;;EconoFlex or PremiumFlex;flex;0;no change fee, plus any fare difference;fee;refundable, for a fee on some routes;
British Airways;[Bb]ritish [Aa]irways|\\bBA\\b;Basic;basic|hand baggage;fee;for a fee on most routes, plus any fare difference;no;only the taxes come back;no checked bag
British Airways;;Standard;standard|\\bplus\\b(?! flex)|\\beconomy\\b;fee;for a fee, plus any fare difference;no;only the taxes come back;one checked bag
British Airways;;Select;select(?! pro);0;no change fee, plus any fare difference;fee;refundable for a fee;one checked bag
British Airways;;Select Pro;select pro|flex\\w*;0;no change fee, plus any fare difference;yes;refunded with no fee;one checked bag and a free seat
Virgin Atlantic;virgin atlantic;Economy Light;light|basic;no;not allowed;no;non-refundable;no checked bag
Virgin Atlantic;;Economy Classic or Delight;classic|delight|standard|\\beconomy\\b;fee;a fee, usually about £50 to £150, plus any fare difference;no;only the taxes come back;
Ryanair;ryan ?air;any fare but Flexi Plus;basic|regular|\\bplus\\b(?<!flexi plus)|value|standard|cheapest;45;£45 or €45 a person each way online and 60 by phone or at the airport, plus any fare difference. Small mistakes are free to fix within 24 hours;no;non-refundable apart from government taxes, less a £20 fee;a new name costs £115 online and £160 at the airport
Ryanair;;Flexi Plus;flexi;0;no change fee, plus any fare difference;no;non-refundable;any seat and Fast Track
easyJet;easy ?jet;Standard;standard|basic|cheapest|economy;49;£30 online 60 or more days ahead and £49 after that, plus any fare difference;fee;£49 within 24 hours of booking, and no refund after that;a new name costs about £60
easyJet;;FLEXI;flexi|flex;0;free changes, within set dates;no;non-refundable after 24 hours;
Wizz Air;wizz;Basic, Go or Smart;basic|\\bgo\\b|smart|standard;45;about €35 to €45 a flight online, more by phone, plus any fare difference;fee;a cancellation fee applies, so little comes back;a new name costs about €50 a flight
Jet2;\\bjet ?2;any fare;.;35;£35 a person each way, plus any fare difference;no;non-refundable;a new name costs £35 a flight
Norwegian;norwegian(?! cruise);LowFare or LowFare+;low ?fare|basic|standard;60;about £60 each way, plus any fare difference;no;non-refundable after 24 hours;
Norwegian;;Flex;flex;0;free changes, plus any fare difference;yes;refundable;
Vueling;vueling;Fly Light or Fly;light|basic|\\bfly\\b|standard;50;from about €50 a flight, plus any fare difference;no;non-refundable;
Aer Lingus;aer lingus;Saver or Plus;saver|plus|basic|standard|economy;35;about €35 in Europe and €90 across the Atlantic, plus any fare difference;no;only the taxes come back;
Lufthansa;lufthansa|\\bswiss(?: air\\w*| international)?\\b|austrian air|brussels airlines;Economy Light;light;300;not allowed on most European routes, and €300 on long ones, plus any fare difference;no;non-refundable;no checked bag
Lufthansa;;Economy Basic or Classic;basic(?! plus)|classic|standard;200;a fee, €200 on long routes, plus any fare difference;no;non-refundable;
Lufthansa;;Economy Basic Plus;basic plus;150;€150 on long routes, plus any fare difference;fee;refundable for €300 on long routes;
Lufthansa;;Economy Flex;flex;0;free changes, plus any fare difference;yes;refundable, free on long routes since June 2026;
Air France;air ?france|\\bklm\\b;Light;light|basic;fee;for a fee, plus any fare difference;no;non-refundable apart from some taxes;no checked bag
Air France;;Standard;standard|classic|\\beconomy\\b;fee;for a fee, or free on some routes, plus any fare difference;no;non-refundable apart from some taxes;one checked bag
Air France;;Flex;flex;0;free changes, plus any fare difference;yes;refundable before departure, with a fee on some long routes;
SAS;\\bSAS\\b|[Ss]candinavian [Aa]ir;Light or Smart;light|smart|\\bgo\\b|standard;fee;for a fee, about €60 a flight in Europe, plus any fare difference;no;non-refundable after 24 hours;
Finnair;finnair;Superlight or Light;light|basic;no;not allowed;no;non-refundable;
Finnair;;Classic;classic|standard;fee;for a fee, plus any fare difference;no;non-refundable;
Finnair;;Flex;flex;0;free changes, plus any fare difference;yes;refundable;
Turkish Airlines;turkish air|\\bthy\\b;EcoFly;eco ?fly|basic|cheapest;fee;for a fee, plus any fare difference;no;non-refundable on most routes;
Turkish Airlines;;ExtraFly;extra ?fly|standard;fee;for a fee, plus any fare difference;fee;refundable for a fee;
Turkish Airlines;;PrimeFly;prime ?fly|flex;0;one or more free changes, plus any fare difference;fee;refundable for a small fee;
Emirates;emirates\\b(?! id);Economy Special;special|basic|cheapest;fee;for a fee, plus any fare difference;no;non-refundable on most routes;one 20 kg or 23 kg bag
Emirates;;Economy Saver;saver;fee;for a fee, plus any fare difference;fee;refundable for a fee;25 kg of bags on most routes
Emirates;;Economy Flex;flex(?! plus);fee;for a small fee, plus any fare difference;fee;refundable for a lower fee;30 kg of bags and a free regular seat
Emirates;;Economy Flex Plus;flex plus;0;free changes, plus any fare difference;yes;refundable;35 kg of bags and free seats
Qatar Airways;qatar(?: airways)?\\b;Economy Lite;lite|light|basic|cheapest;no;not allowed;no;non-refundable;
Qatar Airways;;Economy Classic;classic|standard;fee;for a fee, plus any fare difference;fee;refundable for a fee;
Qatar Airways;;Economy Convenience;convenience;0;one free change, then a fee, plus any fare difference;fee;refundable for a fee;
Qatar Airways;;Economy Comfort;comfort|flex;0;free changes, plus any fare difference;yes;refundable;
Etihad;etihad;Economy Basic or Value;basic|value|cheapest;fee;for a fee, plus any fare difference;fee;little or nothing back on Basic, and a fee on Value;
Etihad;;Economy Comfort or Deluxe;comfort|deluxe|flex;0;free or cheap changes, plus any fare difference;fee;refundable for a small fee or none;
Singapore Airlines;singapore air;Economy Lite;lite|light|basic|cheapest;no;not allowed;no;non-refundable;
Singapore Airlines;;Economy Value;value;200;S$70 on short routes and S$200 on long ones, plus any fare difference;fee;a cancellation fee of S$200 on short routes and S$510 on long ones;
Singapore Airlines;;Economy Standard;standard;70;S$30 on short routes and S$70 on long ones, plus any fare difference;fee;a cancellation fee of S$130 on short routes and S$380 on long ones;
Singapore Airlines;;Economy Flexi;flex\\w*;0;free changes, plus any fare difference;fee;a cancellation fee of S$70 on short routes and S$260 on long ones;
Cathay Pacific;cathay;Economy Light;light|basic|cheapest;fee;for a high fee, plus any fare difference;no;non-refundable;
Cathay Pacific;;Economy Essential;essential|standard;fee;for a fee, plus any fare difference;fee;refundable for a fee;
Cathay Pacific;;Economy Flex;flex;0;free changes, plus any fare difference;fee;refundable for a small fee or none;
Qantas;qantas;Red e-Deal;red|basic|sale|cheapest|standard;121;A$121 on domestic trips, plus any fare difference;credit;a flight credit less A$121, not cash;
Qantas;;Flex;flex;0;free changes on domestic trips, plus any fare difference;fee;refundable for A$121 on domestic trips;
Virgin Australia;virgin australia;Economy Lite;lite|light|basic|cheapest;120;A$120 up to the day of travel, plus any fare difference;no;the fare is lost;
Virgin Australia;;Economy Choice;choice|standard;120;A$120, plus any fare difference;credit;a travel credit less A$120;
Virgin Australia;;Economy Flex;flex;0;no change fee, plus any fare difference;fee;a full travel credit, or a refund less A$120;
Jetstar;jetstar;Starter;starter|basic|cheapest|standard;fee;for a fee, plus any fare difference;no;non-refundable;
IndiGo;\\bindigo\\b|\\b6e\\b;Saver;saver|regular|basic|standard;fee;for a fee that rises near departure, plus any fare difference;fee;refunded less the highest fee, and airport taxes always come back;free to cancel within 48 hours of booking when departure is 7 or more days away, or 15 abroad
IndiGo;;Flexi;flexi;0;one free date change, plus any fare difference;fee;refunded less a lower fee;
Air India;air india(?! express);Value or Basic;value|basic|cheapest|standard;fee;for the regular fee, plus any fare difference;fee;refunded less the regular fee;
Air India;;Classic;classic;fee;for a reduced fee, plus any fare difference;fee;refunded less a reduced fee;
Air India;;Flex;flex;0;free changes, plus any fare difference;fee;refunded less a small fee, capped at 1,000 rupees at home;
Air Peace;air ?peace;Economy Non-Flexi;non-? ?flexi|discount\\w*|promo|basic|cheapest;fee;for a fee up to 2 hours before departure, plus any fare difference;no;non-refundable;valid for 6 months
Air Peace;;Economy Flexi;flexi|standard|full|economy;fee;for a fee up to 2 hours before departure, plus any fare difference;fee;refunded less 25% of the fare, after about 4 weeks;a no-show costs 20,000 naira at home|valid for a year
Ethiopian Airlines;ethiopian;Economy Saver or Basic;saver|basic|standard|economy|cheapest;fee;for a fee that depends on the route, plus any fare difference;fee;refunded less a fee, or nothing on the lowest fares;
Kenya Airways;kenya airways;Economy Light or Smart;light|smart|standard|economy|basic|cheapest;fee;for a fee that depends on the route, plus any fare difference;fee;refunded less a fee, or nothing on Light;
`;
let airline = "";
let said = null;
export const FARES = ROWS.trim().split("\n").map((row) => {
  const [name, words, fare, kind, change, changing, refund, refunding, other = ""] = row.split(";");
  if (words) { airline = name; said = new RegExp(words, name === "British Airways" || name === "SAS" ? "" : "i"); }
  return { airline: airline || name, said, fare, kind: new RegExp(kind, "i"), change: /^\d+$/.test(change) ? Number(change) : change, changing, refund, refunding, other: other ? other.split("|") : [] };
});
