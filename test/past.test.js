import assert from "node:assert/strict";
import { test } from "node:test";
import { gameResult } from "../miners/games/game.js";
import { readBoxes, readLog } from "../miners/games/past.js";

const shelf = {
  "index.txt": "nation-chad|Chad|199\nnation-gabon|Gabon|199\nmlb-ohio-cats|Ohio Cats|198\nmlb-iowa-dogs|Iowa Dogs|198",
  "nation-chad.199.txt": "1994-05-01|Friendly|Chad|Gabon|0|2||Doba, Chad\n1996-06-09|Border Cup|Gabon|Chad|1|1|n|Oslo, Norway~Chad won the shoot-out\n",
  "mlb-ohio-cats.198.txt": "1985-07-04|MLB|Ohio Cats|Iowa Dogs|3|9||first game of two\n1985-07-04|MLB|Ohio Cats|Iowa Dogs|5|4||second game of two\n",
};
shelf["nation-gabon.199.txt"] = shelf["nation-chad.199.txt"];
shelf["mlb-iowa-dogs.198.txt"] = shelf["mlb-ohio-cats.198.txt"];
const env = { PAST: { fetch: async (url) => { const text = shelf[new URL(url).pathname.slice(1)]; return new Response(text ?? "", { status: text ? 200 : 404 }); } } };
globalThis.fetch = async () => new Response("{}", { headers: { "content-type": "application/json" } });
const now = new Date("2026-12-01");

test("past: reads a dated game from the open records", async () => {
  const friendly = await gameResult({ game: "Chad vs Gabon, 1994-05-01", question: "Did Chad win?" }, env, now);
  assert.match(friendly.answer, /^No\. Gabon beat Chad 2-0 on May 1, 1994 in a friendly/);
  assert.equal(friendly.home_team, "Chad");
  const cup = await gameResult({ game: "Gabon vs Chad", question: "What was the 1996 Border Cup score, leaving out the shoot-out?" }, env, now);
  assert.match(cup.answer, /1-1 draw on June 9, 1996.*Chad won the shoot-out/);
});

test("past: names the nearest meeting when none was on the day asked", async () => {
  const found = await gameResult({ game: "Chad vs Gabon, 1994-08-20", question: "Who won?" }, env, now);
  assert.match(found.answer, /no game between Chad and Gabon on August 20, 1994\. Their nearest meeting: Gabon beat Chad 2-0 on May 1, 1994/);
});

test("past: tells two games on one day apart", async () => {
  const found = await gameResult({ game: "Iowa Dogs at Ohio Cats, July 4, 1985", question: "Final runs for both teams?" }, env, now);
  assert.match(found.answer, /Ohio Cats beat Iowa Dogs 5-4/);
  assert.match(found.answer, /earlier that day: Ohio Cats 3, Iowa Dogs 9/);
});

test("past: reads a season page's game log", () => {
  const log = "{| class=x\n|- style=\"background:#fcc;\"\n| 4 || October 12 || Boston || 1–5 || [[2001–02 Ottawa Senators season|Ottawa]] || || Smith || 1–2–0\n|- style=\"background:#cfc;\"\n| 5 || January 3 || Ottawa || 2–3 || Boston || OT || Smith || 2–2–0\n|}";
  const [first, second] = readLog(log, { mine: "Boston Bruins", theirs: "Ottawa Senators", league: "nhl", start: 2001 });
  assert.deepEqual([first.date, first.home, first.names, first.score], ["2001-10-12", "Ottawa Senators", ["Ottawa Senators", "Boston Bruins"], [5, 1]]);
  assert.deepEqual([second.date, second.home, second.score], ["2002-01-03", "Boston Bruins", [3, 2]]);
  assert.match(second.note, /overtime/);
});

test("past: reads match boxes on a club's page", () => {
  const [found] = readBoxes("{{football box collapsible\n|date = 5 March 2003\n|team1 = [[Alpha F.C.|Alpha]]\n|score = 2–2\n|team2 = Beta\n|penaltyscore = 3–4\n}}");
  assert.deepEqual([found.date, found.names, found.score, found.winner], ["2003-03-05", ["Alpha", "Beta"], [2, 2], "Beta"]);
});

test("past: weighs a claim about the team named second", async () => {
  const { answer } = await gameResult({ game: "Iowa Dogs vs Ohio Cats 1985-07-04", question: "Confirm that the Cats won 5-4." }, env, now);
  assert.match(answer, /^Yes\. Ohio Cats beat Iowa Dogs 5-4/);
});
