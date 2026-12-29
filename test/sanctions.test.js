import assert from "node:assert/strict";
import { test } from "node:test";
import { details, readCanada, readCsv, readEu, readOfac, readUk, readUn, shards, wallets } from "../miners/sanctions/build.js";
import service from "../miners/sanctions/index.js";
import { detailFile, shardOf } from "../miners/sanctions/names.js";
import { parseName, screen } from "../miners/sanctions/screen.js";
import { call, get, openLimits } from "./helpers.js";

// Made-up entries in the lists' own layouts.
const SDN = `101,"TESTOVICH, Boris Ivanovich","individual","TEST-EO1] [TEST2",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,"DOB 07 Oct 1952; nationality Russia; Passport 123 (Russia); Digital Currency Address - ETH 0xAbCdEf0123456789aBcDeF0123456789abcdef01; Digital Currency Address - XBT 1TestAddr"
102,"EXAMPLE TRADING COMPANY ""ACME"" LLC",-0- ,"TEST",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- 
104,"TEST PEARL","vessel","TEST",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,"Vessel Registration Identification IMO 1234567."
103,"HIZBALTEST",-0- ,"TEST",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- 
\u001a`;
const ALT = `101,1,"aka","TESTOVITCH, Boris",-0- \n102,2,"fka","OLD ACME",-0- \n`;
const MORE = `101,"essForTheTests234; alt. Digital Currency Address - TRX TTestAddressForTheTests2345678911."\n`;
const EU = `fileGenerationDate;Entity_LogicalId;Entity_EU_ReferenceNumber;Entity_DesignationDate;Entity_Remark;Entity_SubjectType;Entity_Regulation_Programme;NameAlias_WholeName;BirthDate_Year
16/12/2026;1;EU.1.1;;"a; ""b""";P;TST;Борис Тестович;
16/12/2026;1;EU.1.1;;;P;TST;Borys TESTOVICH;
16/12/2026;1;EU.1.1;;;P;TST;;1952
16/12/2026;2;EU.2.2;2020-01-02;;E;TST;Muster Handels GmbH;
`;
const UN = `<L><INDIVIDUAL><FIRST_NAME>ALI</FIRST_NAME><SECOND_NAME>SAMPLE &amp; SON</SECOND_NAME><UN_LIST_TYPE>Test</UN_LIST_TYPE><REFERENCE_NUMBER>TSi.001</REFERENCE_NUMBER><LISTED_ON>2012-12-31</LISTED_ON><INDIVIDUAL_ALIAS><ALIAS_NAME>Abu Sample</ALIAS_NAME></INDIVIDUAL_ALIAS><INDIVIDUAL_DATE_OF_BIRTH><YEAR>1971</YEAR></INDIVIDUAL_DATE_OF_BIRTH></INDIVIDUAL><ENTITY><FIRST_NAME>SAMPLE FRONT</FIRST_NAME><REFERENCE_NUMBER>TSe.001</REFERENCE_NUMBER></ENTITY></L>`;
const CANADA = `<record><Country-Pays>Testland / Testlande</Country-Pays><EntityOrShip-EntiteOuNavire>Nordic Test (Polar Test)</EntityOrShip-EntiteOuNavire><ShipIMONumber-NumeroOMIDuNavire>7654321</ShipIMONumber-NumeroOMIDuNavire><Item-NumeroDarticle>4</Item-NumeroDarticle><DateOfListing-DateDinscription>2024-02-03</DateOfListing-DateDinscription></record>`;
const UK = `Report Date: 23-Dec-2026
Unique ID,UN Reference Number,Name 6,Name 1,Name 2,Name 3,Name 4,Name 5,Name type,Regime Name,Designation Type,Designation source,Date Designated,D.O.B
TST1,,TESTOVICH,Boris,,,,,Primary Name,The Test (Sanctions) (EU Exit) Regulations 2019,Individual,UK,25/02/2022,07/10/1952
TST1,,TESTOVICH,Borya,,,,,Alias,The Test (Sanctions) (EU Exit) Regulations 2019,Individual,UK,25/02/2022,07/10/1952
TST2,TAe.1,"Sample Front, The",,,,,,Primary Name,The Other (Sanctions) Regulations 2020,Entity,UN,29/06/2012,
`;
const us = readOfac("S", SDN, ALT, MORE);
const entries = [...us, ...readUn(UN), ...readEu(EU), ...readUk(UK), ...readCanada(CANADA)];
const files = shards(entries);
const told = details(entries);
const about = { fetched: new Date().toISOString(), ofac: "2026-12-18", un: "2026-12-29", eu: "2026-12-16", uk: "2026-12-23", canada: "2026-12-14", sizes: files.map((text) => text.length) };
const lists = (extra = {}) => ({ LISTS: { fetch: async ({ url }) => { const path = new URL(url).pathname; return new Response(path === "/about.json" ? JSON.stringify({ ...about, ...extra }) : path === "/wallets.txt" ? wallets(us) : path.startsWith("/d/") ? told[Number(path.match(/(\d+)\.txt/)[1])] : files[Number(path.match(/\/s\/(\d+)\.txt/)[1])]); } } });
const ask = (name, extra) => screen({ name }, lists(extra));

test("reads both lists' layouts", () => {
  assert.deepEqual([...readCsv('a,"b ""c"", d"\r\ne,f')], [["a", 'b "c", d'], ["e", "f"]]);
  const [person, body] = readOfac("S", SDN, ALT);
  assert.deepEqual([person.kind, person.programme, person.born, person.names], ["person", "TEST-EO1, TEST2", "1952", ["TESTOVITCH, Boris"]]);
  assert.equal(body.kind, "body");
  const [first] = readUk(UK);
  assert.deepEqual([first.name, first.programme, first.added], ["TESTOVICH, Boris", "Test", "2022-02-25"]);
  const [man, firm] = readEu(EU);
  assert.deepEqual([man.name, man.names, man.born, man.kind, firm.name, firm.added], ["Borys TESTOVICH", [], "1952", "person", "Muster Handels GmbH", "2020-01-02"]);
  const [one, front] = readUn(UN);
  assert.deepEqual([one.name, one.names, one.born, one.added, front.kind], ["ALI SAMPLE & SON", ["Abu Sample"], "1971", "2012-12-31", "body"]);
  const [ship] = readCanada(CANADA);
  assert.deepEqual([ship.name, ship.kind, ship.imo, ship.id, ship.added], ["Nordic Test (Polar Test)", "ship", "7654321", "Testland, 4", "2024-02-03"]);
});

test("reports a match with the list, entry and date, and never says who it is", async () => {
  const found = await ask("Is Boris Testovich on the OFAC list?");
  assert.deepEqual([found.matched, found.name, found.match_score], [true, "Boris Testovich", 1]);
  assert.deepEqual(found.lists.toSorted(), ["EU Consolidated Financial Sanctions List", "UK Sanctions List", "US OFAC SDN List"]);
  assert.match(found.answer, /^Yes, a close name match\. "Boris Testovich" matches 3 sanctions lists\. US OFAC SDN List: /);
  assert.match(found.answer, /No match on the UN or Canadian lists\./);
  assert.match(found.answer, /US OFAC SDN List: TESTOVICH, Boris Ivanovich/);
  assert.match(found.answer, /UK Sanctions List: TESTOVICH, Boris \(Test, born 1952, designated 25 Feb 2022, match confidence 100%\)/);
  assert.match(found.answer, /A name match alone doesn't show that it is the same person/);
  assert.deepEqual(found.matches.map(({ date, date_is }) => [date, date_is]), [["2026-12-18", "list published"], ["2026-12-16", "list published"], ["2022-02-25", "designated"]]);
  assert.deepEqual((await ask("The Sample Front")).lists.toSorted(), ["UK Sanctions List", "UN Security Council Consolidated List"]);
});

test("finds other spellings and orders, and former names", async () => {
  for (const name of ["TESTOVICH, Boris", "boris testovic", "Boris Ivanovich Testovich", "Old Acme", "Hezbaltest", "ACME Example Trading"]) assert.equal((await ask(name)).matched, true, name);
});

test("no match never reads as a clean bill", async () => {
  for (const name of ["Maria Testovich", "Boris Smith", "Jane Doe", "Acme Bakery of Nowhere", "Testovich", "Trading"]) {
    const found = await ask(name);
    assert.deepEqual([found.matched, found.matches, found.lists], [false, [], []], name);
    assert.match(found.answer, ["Testovich", "Trading"].includes(name) ? /^Possible match only\. .*isn't enough to say/ : /^No match\. .* doesn't prove that a person or company is clear\.$/);
  }
  assert.match((await ask("Testovich")).answer, /part of 3 longer listed names: .*TESTOVICH.*check the full name/);
});

test("says a close spelling is close, and names the nearest entry when it isn't enough", async () => {
  const close = await ask("Boris Testovitch Ivanovic");
  assert.equal(close.matched, true);
  assert.match((await ask("Musted Handels")).answer, /^Yes, a close name match\. "Musted Handels" matches 1 sanctions list\. EU Consolidated .*match confidence 95%/);
  assert.match((await ask("Boris Testovich, born 7 March 1980")).answer, /^Probably not the same person\. .*you gave birth date 1980-03-07, and the entry has 1952-10-07/);
  const far = await ask("Boris Testovich Petrov Junior");
  assert.equal(far.matched, false);
  assert.match(far.answer, /The closest listed name is on the .*, with 6\d% similarity, which is below the 85% needed/);
});

test("reads the lists and birth year from the whole question", async () => {
  const whole = (name, question) => screen({ name, question }, lists());
  assert.match((await whole("Boris Testovich", "Screen Boris Testovich, DOB 1952, against the UK and EU lists")).answer, /the birth year agrees\. .*UK Sanctions List: .*EU Cons.*US OFAC SDN List: /);
  assert.match((await whole("Jane Doe", "Is Jane Doe on the OFAC SDN or EU lists?")).answer, /^No match\. "Jane Doe" is not on the US OFAC or EU sanctions lists you asked about, or on the UN, UK or Canadian lists/);
  assert.match((await whole("Muster Handels", "Is Muster Handels on the OFAC list?")).answer, /^No match on the US OFAC list you asked about, but "Muster Handels" has an exact name match on 1 sanctions list\. EU/);
  assert.match((await whole("Jane Doe", "please tell us about Jane Doe")).answer, /is not on the US OFAC, UN, EU, UK or Canadian sanctions lists/);
});

test("finds ships by number and wallets by address, exactly", async () => {
  assert.deepEqual((await ask("vessel PEARL (IMO 1234567)")).matches.map(({ entry }) => entry), ["TEST PEARL"]);
  assert.equal((await ask("vessel Test Pearl")).name, "Test Pearl");
  assert.equal((await ask("IMO 1234568")).matched, false);
  assert.equal((await ask("Polar Test")).matches[0].entry, "Nordic Test (Polar Test)");
  for (const address of ["0xabcdef0123456789abcdef0123456789abcdef01", "Is 1TestAddressForTheTests234 sanctioned?", "TTestAddressForTheTests2345678911"]) assert.deepEqual((await ask(address)).matches.map(({ entry }) => entry), ["TESTOVICH, Boris Ivanovich"], address);
  const clean = await ask("0x0000000000000000000000000000000000000001");
  assert.equal(clean.matched, false);
  assert.match(clean.answer, /doesn't prove the wallet is clear/);
});

test("never states that someone is or isn't sanctioned", async () => {
  for (const name of ["Boris Testovich", "Jane Doe", "Old Acme"]) assert.doesNotMatch((await ask(name)).answer, /sanctioned|\bis clear\b(?<!person or company is clear)/i);
});

test("refuses a country, an empty name and an old copy of the lists", async () => {
  await assert.rejects(ask("Iran"), { status: 422 });
  await assert.rejects(ask("??"), { status: 400 });
  await assert.rejects(ask("Boris Testovich", { fetched: "2026-01-01T00:00:00Z" }), { status: 503 });
  await assert.rejects(screen({ name: "Boris Testovich" }, { LISTS: { fetch: async () => new Response("", { status: 404 }) } }), { status: 503 });
});

test("takes the name out of a question", () => {
  const wanted = { "Is Bank of Moscow sanctioned?": "Bank of Moscow", 'Screen "Example Oil Company" against sanctions lists': "Example Oil Company", "is there a sanctions match for Kim Jong Un?": "Kim Jong Un", "Has Roman Example been designated by the UK?": "Roman Example", "Ivan Example, born 1970": "Ivan Example" };
  for (const [text, name] of Object.entries(wanted)) assert.equal(parseName(text), name);
});

test("files names by sound and answers over HTTP", async () => {
  assert.equal(shardOf("hezbollah"), shardOf("hizballah"));
  assert.equal(shardOf("osama"), shardOf("usama"));
  const { status, body } = await call(service, get("/v1/screen?name=Boris%20Testovich"), { ...openLimits, ...lists() });
  assert.deepEqual([status, body.matched, Object.keys(body)[0]], [200, true, "answer"]);
});

test("weighs the details a question gives against the entry", async () => {
  const whole = (name, question) => screen({ name, question }, lists()).then(({ answer }) => answer);
  assert.match(await whole("Boris Testovich", "Is Boris Testovich, a Russian national born 7 October 1952, on the OFAC list?"), /^Yes, a close name match, and the birth date and nationality agree\./);
  assert.match(await whole("Boris Testovich", "Is Boris Testovich, a teacher from Spain born on 2 May 1990, on the OFAC list?"), /^Probably not the same person\. .*you gave birth date 1990-05-02, and the entry has 1952-10-07; you gave nationality Spain, and the entry has Russia/);
  assert.match(await whole("Test Pearl", "Is the tanker Test Pearl, IMO 7777777, the ship OFAC lists?"), /^Probably not the same ship\. .*you gave IMO number 7777777, and the entry has 1234567/);
  assert.match(await whole("Test Pearl", "Is the tanker Test Pearl, IMO 1234567, on the SDN list?"), /^Yes, an exact name match, and the IMO number agrees\./);
});

test("says what the entry says, and under which programme", async () => {
  const whole = (name, question) => screen({ name, question }, lists()).then(({ answer }) => answer);
  assert.match(await whole("Boris Testovich", "What do the remarks on Boris Testovich's OFAC entry say, and what are the aliases?"), /entry says: DOB 07 Oct 1952; nationality Russia; Passport 123 \(Russia\).* 3 crypto addresses are listed for it\. Other names on it: TESTOVITCH, Boris\./);
  assert.match(await whole("Hizbaltest", "Is Hizbaltest listed under SDGT?"), /^No, not under SDGT\. "Hizbaltest" is listed, but under TEST\./);
});

test("tells two parties apart", async () => {
  const whole = (question) => screen({ name: question, question }, lists()).then(({ answer }) => answer);
  assert.match(await whole("Is Old Acme the same company as Example Trading Company Acme?"), /^Yes\. "Old Acme" and "Example Trading Company Acme" lead to the same entry: /);
  assert.match(await whole("Is Boris Testovich the same person as Ali Sample on the sanctions lists?"), /^No, they are separate entries\./);
  assert.match(await whole("Are Muster Handels GmbH and Blue Kite Bakery the same company?"), /^Nothing on the lists shows that they are the same\. "Muster Handels GmbH" is listed as/);
});
