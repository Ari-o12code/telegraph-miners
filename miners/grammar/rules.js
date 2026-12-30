// Plain corrections for when the model is out: words that are always wrong, and patterns that are nearly always wrong.
const MISSPELT = `recieve receive, recieved received, reciept receipt, beleive believe, belive believe, acheive achieve, adress address, accomodate accommodate, accomodation accommodation, occured occurred, occurence occurrence, occuring occurring, seperate separate, seperated separated, seperately separately, definately definitely, definatly definitely, defiantely definitely, goverment government, enviroment environment, tommorow tomorrow, tommorrow tomorrow, tomorow tomorrow, untill until, wich which, whit with, teh the, thier their, freind friend, freinds friends, wierd weird, neccessary necessary, necesary necessary, necessery necessary, begining beginning, buisness business, bussiness business, calender calendar, collegue colleague, collegues colleagues, comming coming, commitee committee, concious conscious, definate definite, dissapear disappear, dissapoint disappoint, dissapointed disappointed, embarass embarrass, embarassed embarrassed, embarassing embarrassing, existance existence, experiance experience, familar familiar, finaly finally, foriegn foreign, fourty forty, foward forward, garantee guarantee, gaurantee guarantee, grammer grammar, happend happened, harrass harass, hieght height, immediatly immediately, independant independent, intresting interesting, interupt interrupt, knowlege knowledge, liason liaison, libary library, lisence licence, maintainance maintenance, maintenence maintenance, millenium millennium, mispell misspell, neighbor's neighbor's, noticable noticeable, ocasion occasion, occassion occasion, ommit omit, oppurtunity opportunity, oportunity opportunity, paralel parallel, particulary particularly, peice piece, percieve perceive, persistant persistent, posession possession, prefered preferred, privelege privilege, priviledge privilege, probaly probably, proffesional professional, profesional professional, promiss promise, publically publicly, realy really, recomend recommend, reccomend recommend, reccommend recommend, refered referred, relevent relevant, religous religious, remeber remember, repitition repetition, resturant restaurant, restaraunt restaurant, rythm rhythm, scedule schedule, shedule schedule, sieze seize, similiar similar, sincerly sincerely, speach speech, succesful successful, successfull successful, sucessful successful, succesfully successfully, suprise surprise, suprised surprised, surprized surprised, tendancy tendency, therefor therefore, threshhold threshold, togather together, truely truly, tounge tongue, unfortunatly unfortunately, usefull useful, vaccum vacuum, wether whether, writting writing, writen written, yeild yield, alot a_lot, allready already, alright alright, arguement argument, athiest atheist, basicly basically, beatiful beautiful, beautifull beautiful, becuase because, becouse because, bicyle bicycle, choclate chocolate, cemetary cemetery, changable changeable, collectable collectible, completly completely, critisism criticism, curiousity curiosity, decieve deceive, desparate desperate, dilema dilemma, disasterous disastrous, ecstacy ecstasy, equiptment equipment, exagerate exaggerate, excercise exercise, explaination explanation, extreemly extremely, facinating fascinating, febuary February, flourescent fluorescent, fulfil fulfil, greatful grateful, guidence guidance, higene hygiene, humourous humorous, hygeine hygiene, imediately immediately, inteligent intelligent, jewelery jewellery, judgement judgement, kernal kernel, lightening lightning, lonliness loneliness, mathmatics mathematics, medecine medicine, minature miniature, mischievious mischievous, mountian mountain, neice niece, nineth ninth, orignal original, parliment parliament, playright playwright, potatos potatoes, tomatos tomatoes, heros heroes, prescence presence, pronounciation pronunciation, quizes quizzes, reconize recognize, rember remember, sentance sentence, sergent sergeant, sinceerly sincerely, strenght strength, lenght length, studing studying, temperture temperature, tommorows tomorrow's, tryed tried, vegtable vegetable, vehical vehicle, visable visible, wensday Wednesday, wednessday Wednesday, wellcome welcome, wonderfull wonderful, carefull careful, helpfull helpful, yesturday yesterday, yesterady yesterday, goed went, buyed bought, catched caught, teached taught, thinked thought, runned ran, eated ate, bringed brought, writed wrote, childs children, childrens children, mouses mice, sheeps sheep, peoples people, informations information, furnitures furniture, advices advice, homeworks homework, equipments equipment, luggages luggage, irregardless regardless, earlyer earlier, happyer happier, easyer easier, busyer busier, tierd tired, tird tired, realise realise, wouldof would_have`;
const SPELL = new Map(MISSPELT.split(", ").map((pair) => pair.split(" ")).filter(([from, to]) => from !== to).map(([from, to]) => [from, to.replace("_", " ")]));
const BARE = { dont: "don't", doesnt: "doesn't", didnt: "didn't", cant: "can't", wont: "won't", isnt: "isn't", arent: "aren't", wasnt: "wasn't", werent: "weren't", hasnt: "hasn't", havent: "haven't", hadnt: "hadn't", couldnt: "couldn't", wouldnt: "wouldn't", shouldnt: "shouldn't", im: "I'm", ive: "I've", youre: "you're", theyre: "they're", thats: "that's", whats: "what's", heres: "here's", theres: "there's", youve: "you've", weve: "we've", theyve: "they've", hes: "he's", shes: "she's", itll: "it'll" };

const HE = "(?:he|she|it|everyone|everybody|someone|nobody|this|that|my (?:mother|father|brother|sister|friend|boss|teacher|dog|cat|son|daughter)|the (?:man|woman|boy|girl|dog|cat|teacher|manager|company|car|train|child|student|doctor))";
const WE = "(?:we|they|you|these|those|people|the (?:children|students|dogs|cats|men|women|boys|girls|teachers|workers|results|books|cars|players|employees|documents|files|reports|customers|parents)|my (?:friends|parents|brothers|sisters|colleagues))";
const third = (verb) => (verb === "have" ? "has" : verb === "do" ? "does" : verb === "be" ? "is" : /[^aeiou]y$/.test(verb) ? `${verb.slice(0, -1)}ies` : /(?:s|x|z|ch|sh|o)$/.test(verb) ? `${verb}es` : `${verb}s`);
const VERB = "go|like|want|need|have|do|make|take|work|live|play|eat|drink|run|walk|write|read|know|think|say|look|come|give|speak|love|hate|help|start|study|try|watch|teach|sell|buy|use|call|feel|seem|believe|enjoy|sleep";
const PAST = { go: "went", goes: "went", eat: "ate", see: "saw", buy: "bought", come: "came", run: "ran", make: "made", take: "took", have: "had", write: "wrote", give: "gave", meet: "met", do: "did", is: "was", are: "were", visit: "visited", play: "played", watch: "watched", call: "called", finish: "finished", work: "worked", walk: "walked", start: "started", drink: "drank", find: "found", lose: "lost", send: "sent", tell: "told", leave: "left", forget: "forgot", win: "won", arrive: "arrived" };
const PART = { went: "gone", came: "come", did: "done", saw: "seen", ate: "eaten", wrote: "written", took: "taken", gave: "given", ran: "run", drank: "drunk", broke: "broken", spoke: "spoken", drove: "driven", forgot: "forgotten", began: "begun", knew: "known", chose: "chosen", fell: "fallen", grew: "grown", threw: "thrown", stole: "stolen" };
const BASE = { went: "go", came: "come", saw: "see", ate: "eat", wrote: "write", took: "take", gave: "give", ran: "run", bought: "buy", got: "get", made: "make", had: "have", knew: "know", told: "tell", left: "leave", found: "find", lost: "lose", won: "win", goes: "go", likes: "like", wants: "want", needs: "need", has: "have", does: "do", makes: "make", works: "work", knows: "know", finished: "finish", called: "call", arrived: "arrive", worked: "work", played: "play", received: "receive", sent: "send", understood: "understand", wanted: "want", liked: "like" };
const DOING = "going|coming|making|doing|playing|working|waiting|leaving|trying|running|eating|taking|getting|looking|having|moving|planning|happy|late|ready|sure|very|not|always|all|here|both|supposed|excited|tired|busy|wrong|right|welcome|my|a|an|the";

// Each rule: what to look for, what to put, and why. A function gets the match and its groups.
const RULES = [
  [/\b(\w+)\s+\1\b(?<!\b(?:had had|that that|very very|bye bye|no no|ha ha))/gi, (_, word) => word, "repeated word"],
  [/(?<=\w )\b(?:to|too) (much|many|late|early|big|small|expensive|fast|slow|hot|cold|hard|difficult|long|tired|loud|heavy|often)\b(?<!too \w+)/gi, "too $1", "\"to\" for \"too\""],
  [/\b(could|should|would|must|might) of\b/gi, "$1 have", "\"of\" for \"have\""],
  [new RegExp(`\\btheir (?=(?:${DOING.replace("|my|a|an|the", "")})\\b)`, "gi"), "they're ", "\"their\" for \"they're\""],
  [/\btheir (?=(?:is|are|was|were|has been|have been|seems?|will be)\b)/gi, "there ", "\"their\" for \"there\""],
  [/\b(over|go|went|sit|stand|right|been|get|got|live|lives|stay|be) (?:their|they're)(?=\s*(?:[.,!?]|$|\b(?:every|last|next|yesterday|tomorrow|today|and|before|now)\b))/gi, "$1 there", "\"their\" for \"there\""],
  [/\b(?:there|they're) (?=(?:house|car|dog|cat|homework|children|parents|friends?|money|time|work|job|own|new|old|name|names|team|teacher|books?|phones?|bags?|mother|father|office|company|opinion|plans?|decision)\b)(?!\w+ (?:is|are) (?:a|an|no|some))/gi, "their ", "\"there\" for \"their\""],
  [new RegExp(`\\byour (?=(?:${DOING.replace("|my|a|an|the", "|a|an|the|my")})\\b)`, "gi"), "you're ", "\"your\" for \"you're\""],
  [/\byou're (?=(?:house|car|dog|cat|homework|children|parents|friends?|money|time|work|job|own|name|team|teacher|books?|phone|bag|mother|father|office|account|order|email|password|help|support|opinion)\b)/gi, "your ", "\"you're\" for \"your\""],
  [/\bits (?=(?:a|an|the|not|very|been|going|raining|too|so|my|your|important|clear|time|cold|hot|late|easy|hard|difficult|possible|nice|good|great|been|just|really|only|okay|ok|likely|true)\b)/gi, "it's ", "\"its\" for \"it's\""],
  [/\bit's (?=(?:own|tail|wings|name|colou?r|size|price|food|owner|roof|legs?|eyes|users|customers|employees|performance|population|capital|surface|headquarters)\b)/gi, "its ", "\"it's\" for \"its\""],
  [/\b(more|less|better|worse|rather|other|bigger|smaller|taller|older|younger|faster|slower|higher|lower|greater|fewer|earlier|later|cheaper|stronger|easier|harder) then\b/gi, "$1 than", "\"then\" for \"than\""],
  [/\b(\w+er) then (?=(?:me|him|her|us|them|you|I|he|she|we|they|the|my|your|his|our|their|a|an|last|ever|expected)\b)/gi, "$1 than ", "\"then\" for \"than\""],
  [/\b(don't|doesn't|didn't|not|never|will|to|going to|can|could|might|'ll) loose\b/gi, "$1 lose", "\"loose\" for \"lose\""],
  [/\b(the|an|any|no|big|major|negative|positive|significant|great|little|side) affect(s?)\b/gi, "$1 effect$2", "\"affect\" for \"effect\""],
  [/\b(will|can|could|may|might|would|not|to|doesn't|didn't|won't|does|did) effect (?=(?:the|my|your|our|his|her|their|us|you|me|how|sales|people|performance|all|every\w*|many|most|both|each|anyone)\b)/gi, "$1 affect ", "\"effect\" for \"affect\""],
  [/\b(my|the|this|for your|your) advise\b/gi, "$1 advice", "\"advise\" for \"advice\""],
  [/\bpiece of mind\b/gi, "peace of mind", "\"piece\" for \"peace\""],
  [/\bwho's (?=(?:car|book|bag|phone|house|idea|turn|fault)\b)/gi, "whose ", "\"who's\" for \"whose\""],
  [/\b(I|we|they|you|he|she) (?:has|have|had) (went|came|did|saw|ate|wrote|took|gave|ran|drank|broke|spoke|drove|forgot|began|knew|chose|fell|grew|threw|stole)\b/gi, (whole, who, verb) => whole.replace(verb, PART[verb.toLowerCase()]), "past participle"],
  [/\b(have|has|had) (went|came|did|saw|ate|wrote|took|gave|ran|drank|broke|spoke|drove|forgot|began|knew|chose|fell|grew|threw|stole)\b/gi, (_, have, verb) => `${have} ${PART[verb.toLowerCase()]}`, "past participle"],
  [/\b(I|he|she|we|they|you) seen\b/gi, "$1 saw", "verb form"],
  [/\b(I|he|she|we|they|you) done (?=(?:it|the|my|his|her|a)\b)/gi, "$1 did ", "verb form"],
  [new RegExp(`\\b(did not|didn't|does not|doesn't|did (?:I|you|he|she|we|they|it)|does (?:he|she|it)) (${Object.keys(BASE).join("|")})\\b`, "gi"), (_, before, verb) => `${before} ${BASE[verb.toLowerCase()]}`, "base verb after \"did\" or \"does\""],
  [new RegExp(`\\b(${HE}) don't\\b`, "gi"), "$1 doesn't", "subject and verb disagree"],
  [new RegExp(`\\b(I|${WE}) doesn't\\b`, "gi"), "$1 don't", "subject and verb disagree"],
  [new RegExp(`(?<!\\b(?:does|did|do|can|will|let|make|made|see|saw|if|may|should|would|could|must|to|help|and|n't|that|of|with|for|in|on|than|or|nor|suggest|recommend|insist|both)\\s)\\b(${HE}) (${VERB})\\b(?! (?:and|or)\\b)`, "gi"), (whole, who, verb) => (/^(?:this|that)$/i.test(who) && !/^(?:need|have|look|seem|cost)$/i.test(verb) ? whole : `${who} ${third(verb.toLowerCase())}`), "subject and verb disagree"],
  [new RegExp(`\\b(${WE}|I) was\\b(?<!\\bI was)`, "gi"), "$1 were", "subject and verb disagree"],
  [new RegExp(`\\b(${WE}) (?:is)\\b`, "gi"), "$1 are", "subject and verb disagree"],
  [new RegExp(`\\b(${WE}|I) has\\b`, "gi"), "$1 have", "subject and verb disagree"],
  [new RegExp(`\\b(${HE.replace("|this|that", "")}) (?:are)\\b`, "gi"), "$1 is", "subject and verb disagree"],
  [new RegExp(`\\b(${HE.replace("|this|that", "")}) were\\b(?<!\\b(?:if|and|or|though|wish) (?:\\w+ )?\\w+ were)`, "gi"), "$1 was", "subject and verb disagree"],
  [/\bif (I|he|she|it) was (?=(?:you|me|him|her|them|president|rich)\b)/gi, "if $1 were ", "conditional"],
  [/\b(the (?!(?:series|news|species|address|business|process|boss|class|glass|bus|status|analysis|basis|gas|loss|press|success|access|campus|crisis|virus|focus)\b)\w+s) of (the|this|our|my|his|her|a) (\w+) (is|was|has|shows|needs|seems|makes|means|suggests|looks)\b/gi, (_, many, the, noun, verb) => `${many} of ${the} ${noun} ${{ is: "are", was: "were", has: "have" }[verb.toLowerCase()] ?? verb.replace(/s$/, "")}`, "subject and verb disagree"],
  [/\bpeople (prefers|likes|wants|needs|thinks|says|knows|goes|makes|uses|lives|works|buys|loves|believes)\b/gi, (_, verb) => `people ${verb === "goes" ? "go" : verb.replace(/s$/, "")}`, "subject and verb disagree"],
  [/\b(tell me|know|wonder|ask(?:ed)? (?:me|him|her)?|explain|understand|show me) (where|what|who|when|how|why) (is|are|was|were) ((?:the|my|your|his|her|our|their) \w+)(?=\s*(?:[.?!,]|$))/gi, "$1 $2 $4 $3", "word order"],
  [/\bI (?:is|are)\b/g, "I am", "subject and verb disagree"],
  [/\bthere is (many|several|two|three|four|five|six|some \w+s\b|a lot of \w+s\b)/gi, "there are $1", "subject and verb disagree"],
  [/\b(each|one|every one|neither|none|either) of (the|my|our|these|those|his|her|their) (\w+s|people|children|men|women) (are|were|have)\b/gi, (_, one, the, noun, verb) => (/^none$/i.test(one) ? _ : `${one} of ${the} ${noun} ${{ are: "is", were: "was", have: "has" }[verb.toLowerCase()]}`), "subject and verb disagree"],
  [new RegExp(`\\b(yesterday|last (?:night|week|month|year|monday|friday|sunday|summer)|(?:two|three) days ago),? (I|he|she|we|they|you) (${Object.keys(PAST).join("|")})\\b`, "gi"), (whole, when, who, verb) => whole.replace(new RegExp(`${verb}$`, "i"), PAST[verb.toLowerCase()]), "past tense"],
  [new RegExp(`\\b(I|he|she|we|they|you) (${Object.keys(PAST).filter((one) => !/^(?:is|are)$/.test(one)).join("|")})(?=\\b[^.!?]{0,50}\\b(?:yesterday|last (?:night|week|month|year|summer)|\\w+ (?:days|weeks|months|years) ago)\\b)`, "gi"), (_, who, verb) => `${who} ${PAST[verb.toLowerCase()]}`, "past tense"],
  [/\bme and (him|her|my \w+|[A-Z][a-z]+) (?:was|were) /gi, (_, other) => `${{ him: "he", her: "she" }[other.toLowerCase()] ?? other} and I were `, "subject pronoun"],
  [/\b(two|three|four|five|six|seven|eight|nine|ten|many|several|few|all) (\w{3,})'s\b(?! (?:\w+ )?(?:own|\w+ (?:is|are|was|were)))/gi, "$1 $2s", "apostrophe in a plural"],
  [/^(["']?)lets (?=(?:go|eat|see|try|talk|meet|start|make|do|take|play|have|get|be|not|find|look|keep|just)\b)/gi, "$1Let's ", "missing apostrophe"],
  [/\b(let's eat) (grandma|grandpa|mum|mom|dad|kids|children|everyone|guys)\b/gi, "$1, $2", "comma before a name"],
  [/\b(more|less|fewer|better|worse|\w{3,}er)\b([^.!?,]{1,40}?) then (?=(?:before|usual|ever|last|the|in|we|I|you|they|he|she|it)\b)/gi, "$1$2 than ", "\"then\" for \"than\""],
  [/\b(the (?:list|box|group|set|pair|bunch|collection|range|bag|stack|pile|bottle|quality|cost|price|number|use|size|colou?r) of (?:the |these |those |my |our )?(?:\w+ )?\w+s) (are|were|have)\b/gi, (_, whole, verb) => `${whole} ${{ are: "is", were: "was", have: "has" }[verb.toLowerCase()]}`, "subject and verb disagree"],
  [/^((?!(?:if|when|while|after|before|although|though|because|since|as|in|on|at|for|with|once|unless|whenever|to|by|despite|during|yesterday|then|however|instead|first|finally|also|so|today|tomorrow|now|last|next|from|until|without|even|well|yes|no|unfortunately|fortunately)\b)(?:[^\s,.!?;]+\s+){3,}[^\s,.!?;]+), (it|this|he|she|they|we|I) (?=(?:is|are|was|were|will|has|have|had|can|covers|needs|works|looks|went|took|makes|made|did|does|said|came)\b)/gi, (_, before, who) => `${before}; ${who} `, "two sentences joined by a comma"],
  [/\bme and (my \w+|him|her|[A-Z][a-z]+) (?=(?:went|go|are|were|have|will|like|want|saw|had|play|live|work)\b)/gi, (_, other) => `${{ him: "he", her: "she" }[other.toLowerCase()] ?? other} and I `, "subject pronoun"],
  [/\b(between|with|for|to|from) (you|him|her|my \w+|[A-Z][a-z]+) and I\b/g, "$1 $2 and me", "object pronoun"],
  [/\b(?:a) (?=(?:apple|orange|egg|umbrella|hour|honest|engineer|idea|elephant|interesting|important|old|open|error|email|invoice|issue|animal|artist|actor|accident|island|ice|orange|uncle|aunt|airport|architect|answer|example|excellent|easy|early|empty|expensive|unusual|unhappy|urgent|office|order|offer|update|account|address|attempt|agreement|employee|opportunity|option)\b)/gi, (one) => (one[0] === "A" ? "An " : "an "), "\"a\" for \"an\""],
  [/\b(?:an) (?=(?:university|unique|european|one|useful|user|book|car|dog|cat|house|big|good|new|great|nice|small|man|woman|boy|girl|table|year|job|report|problem|company|computer|phone|friend|teacher|doctor|student|meeting|letter|picture)\b)/gi, (one) => (one[0] === "A" ? "A " : "a "), "\"an\" for \"a\""],
  [/\b(two|three|four|five|six|seven|eight|nine|ten|many|several|few|these|those|both) (apple|book|car|dog|cat|student|teacher|friend|day|week|month|year|hour|minute|chair|table|house|brother|sister|son|daughter|boy|girl|language|city|country|mistake|problem|question|email|file|report|item|person|child)\b(?!-)/gi, (_, count, noun) => `${count} ${{ person: "people", child: "children", city: "cities", country: "countries" }[noun.toLowerCase()] ?? `${noun}s`}`, "plural"],
  [/\b(much) (people|books|cars|friends|mistakes|problems|questions|students|things|times)\b/gi, "many $2", "\"much\" for \"many\""],
  [/\bless (people|books|cars|friends|mistakes|problems|questions|students|items|errors)\b/gi, "fewer $1", "\"less\" for \"fewer\""],
  [/\bmore (better|bigger|faster|easier|cheaper|smaller|stronger|older|younger|taller|worse|nicer|happier)\b/gi, "$1", "double comparative"],
  [/\bmost (best|biggest|fastest|easiest|cheapest|smallest|strongest|oldest|tallest|worst|nicest|happiest)\b/gi, "$1", "double superlative"],
  [/\b(don't|doesn't|didn't|can't|won't|haven't|hasn't) (\w+) (nothing|nobody|nowhere|no one)\b/gi, (_, not, verb, none) => `${not} ${verb} ${{ nothing: "anything", nobody: "anybody", nowhere: "anywhere", "no one": "anyone" }[none.toLowerCase()]}`, "double negative"],
  [/\b(depend|depends|depending) of\b/gi, "$1 on", "preposition"], [/\bmarried with\b/gi, "married to", "preposition"], [/\bgood in (?=(?:math|maths|english|sports?|cooking|chess|swimming)\b)/gi, "good at ", "preposition"], [/\bdiscuss about\b/gi, "discuss", "preposition"], [/\b(interested) (?:on|about|for)\b/gi, "$1 in", "preposition"],
  [/\b(look|looking|looks) forward to (hear|see|meet|work|read|speak|receive|visit)\b/gi, "$1 forward to $2ing", "verb form"],
  [/\bi\b(?=['’\s,.!?]|$)/g, "I", "capital letter"],
  [/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|april|june|july|august|september|october|november|december|english|french|german|spanish|chinese|arabic|nigeria|nigerian|africa|african|london|paris|lagos|abuja|america|american|england|india|indian|china|japan|germany|france|europe|canada|google|microsoft)\b/g, (word) => word.replace(/^./, (letter) => letter.toUpperCase()), "capital letter"],
  [/ +([,.!?;:])(?=\s|$)/g, "$1", "space before punctuation"],
  [/([,;])(?=[A-Za-z])/g, "$1 ", "space after punctuation"],
  [/(^|(?<!\b(?:e\.g|i\.e|etc|vs|approx|no|a\.m|p\.m))[.!?]\s+)([a-z])(?!\.)/g, (_, before, letter) => `${before}${letter.toUpperCase()}`, "capital letter"],
];

const keepCase = (from, to) => (/^\p{Lu}/u.test(from) ? to.replace(/^./, (letter) => letter.toUpperCase()) : to);

// The text with its plain errors put right, or null for a long text in which none is found.
export function byRules(given) {
  const asked = given.match(/^(?:[^\n:]{0,120}\b(?:sentence|text|grammar|paragraph|correct|proofread|check|errors?|fix)\b[^\n:]{0,60}):\s*([\s\S]+)$/i)?.[1] ?? given.match(/["“]([^"”]{8,})["”]/)?.[1] ?? given;
  const original = asked.trim().replace(/^["“'‘]|["”'’]$/g, "").trim();
  const changes = [];
  const note = (from, to, why) => { if (from.trim() !== to.trim() || from.length !== to.length) changes.push({ from: from.trim() || from, to: to.trim() || to, why }); };
  let text = original.replace(/’/g, "'").replace(/[\p{L}']+/gu, (word) => {
    const low = word.toLowerCase();
    const right = SPELL.get(low) ?? BARE[low];
    if (!right) return word;
    note(word, keepCase(word, right), BARE[low] ? "missing apostrophe" : "spelling");
    return keepCase(word, right);
  });
  for (const [pattern, to, why] of RULES) {
    text = text.replace(pattern, (...found) => {
      const groups = found.slice(0, found.findIndex((one, at) => at > 0 && typeof one === "number"));
      const put = keepCase(found[0].trimStart(), typeof to === "function" ? to(...groups) : to.replace(/\$(\d)/g, (_, n) => groups[n] ?? ""));
      note(found[0], put, why);
      return put;
    });
  }
  if (/[\p{L}\d]$/u.test(text) && text.split(/\s+/).length > 2) {
    const mark = /^(?:who|what|when|where|which|why|how|is|are|do|does|did|can|could|will|would|have|has)\b/i.test(text.split(/[.!?]\s+/).at(-1)) ? "?" : ".";
    note(text.split(/\s+/).at(-1), `${text.split(/\s+/).at(-1)}${mark}`, "end punctuation");
    text += mark;
  }
  // Longer text can hold faults that these checks don't know.
  return changes.length || text.split(/\s+/).length <= 40 ? { original, corrected: text, changes, language: "English" } : null;
}
