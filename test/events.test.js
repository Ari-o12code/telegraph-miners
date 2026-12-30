import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { gameResult, teamsIn } from "../miners/games/game.js";
import { eventOutcome } from "../miners/outcomes/outcome.js";

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });
const market = (name, question, prices, closed = true, outcomes = ["Yes", "No"]) => ({ groupItemTitle: name, question, slug: question.toLowerCase().replace(/\W+/g, "-"), closed, outcomes, outcomePrices: prices });
function serve({ events = [], single = null }) {
  globalThis.fetch = async (url) => new Response(JSON.stringify(String(url).includes("public-search") ? { events } : String(url).includes("gamma-api") ? (single ? [single] : []) : {}), { headers: { "content-type": "application/json" } });
}

test("games: finds the two teams in different wordings", () => {
  assert.deepEqual(teamsIn("Lakers vs Celtics 2026-02-22"), ["Lakers", "Celtics"]);
  assert.deepEqual(teamsIn("Did Arsenal beat Chelsea on March 1, 2026?"), ["Arsenal", "Chelsea"]);
  assert.deepEqual(teamsIn("Green Bay Packers at Chicago Bears, December 25 2026"), ["Green Bay Packers", "Chicago Bears"]);
  assert.equal(teamsIn("Super Bowl LX"), null);
});

test("games: gives the score, the home side and a yes or no", async () => {
  serve({
    events: [{ title: "Bulls vs. Heat", slug: "nba-chi-mia-2026-03-05", closed: true, endDate: "2026-03-06T00:00:00Z", markets: [market("", "Bulls vs. Heat", ["0", "1"], true, ["Bulls", "Heat"])] }],
    single: { closed: true, outcomes: '["Bulls","Heat"]', outcomePrices: '["0","1"]', question: "Bulls vs. Heat", events: [{ title: "Bulls vs. Heat", slug: "nba-chi-mia-2026-03-05", score: "98-104", eventDate: "2026-03-05" }] },
  });
  const found = await gameResult({ game: "Bulls vs Heat", question: "Did the Bulls beat the Heat on March 5, 2026?" }, {}, new Date("2026-04-01"));
  assert.match(found.answer, /^No\. Heat beat Bulls 104-98 on March 5, 2026/);
  assert.equal(found.home_team, "Heat");
  assert.equal(found.home_score, 104);
});

test("outcomes: names the winner and checks a claim", async () => {
  serve({ events: [{ title: "Eurovision Winner 2026", slug: "eurovision-winner-2026", closed: true, endDate: "2026-05-16T00:00:00Z", markets: [market("Albania", "Will Albania win Eurovision 2026?", ["0", "1"]), market("Norway", "Will Norway win Eurovision 2026?", ["1", "0"])] }] });
  const won = await eventOutcome({ event: "Eurovision 2026", question: "Did Albania win Eurovision 2026?" }, {}, new Date("2026-06-01"));
  assert.match(won.answer, /^No\. Norway won/);
  assert.equal(won.resolved_yes, false);
});

test("outcomes: reads one deadline out of several", async () => {
  serve({ events: [{ title: "When will the bridge open?", slug: "bridge", closed: false, endDate: "2027-12-31T00:00:00Z", markets: [market("by June 30, 2026", "Will the bridge open by June 30, 2026?", ["0", "1"]), market("by December 31, 2027", "Will the bridge open by December 31, 2027?", ["0.4", "0.6"], false)] }] });
  assert.match((await eventOutcome({ event: "bridge open", question: "Did the bridge open by June 30, 2026?" }, {}, new Date("2026-12-01"))).answer, /^No\./);
  assert.match((await eventOutcome({ event: "When will the bridge open", question: "" }, {}, new Date("2026-12-01"))).answer, /isn't decided yet/);
});

test("scores: tells a live game, a fixture and a last result apart", async () => {
  const { scoreNow } = await import("../miners/scores/score.js");
  const row = (extra, closed) => ({ closed, outcomes: '["Bulls","Heat"]', outcomePrices: closed ? '["0","1"]' : '["0.5","0.5"]', question: "Bulls vs. Heat", slug: "nba-chi-mia-2026-03-05", events: [{ title: "Bulls vs. Heat", slug: "nba-chi-mia-2026-03-05", eventDate: "2026-03-05", startTime: "2026-03-05T23:00:00Z", ...extra }] });
  let now = row({ score: "50-61", live: true, period: "Q3" }, false);
  globalThis.fetch = async (url) => new Response(JSON.stringify(String(url).includes("public-search") ? { events: [{ title: "Bulls vs. Heat", slug: "nba-chi-mia-2026-03-05", closed: now.closed, endDate: "2026-03-05T23:00:00Z", markets: [{ question: "Bulls vs. Heat", slug: "nba-chi-mia-2026-03-05", closed: now.closed, outcomes: ["Bulls", "Heat"], outcomePrices: ["0.5", "0.5"] }] }] } : String(url).includes(`closed=${now.closed}`) ? [now] : []), { headers: { "content-type": "application/json" } });
  const live = await scoreNow({ game: "Bulls vs Heat", question: "" }, {}, new Date("2026-03-05T23:50:00Z"));
  assert.equal(live.status, "in progress");
  assert.match(live.answer, /Heat lead Bulls 61-50 in the 3rd quarter/);
  now = row({}, false);
  assert.match((await scoreNow({ game: "Bulls vs Heat", question: "When is it?" }, {}, new Date("2026-03-04T10:00:00Z"))).answer, /set for March 5, 2026 at 23:00 UTC/);
  now = row({ score: "98-104", ended: true }, true);
  assert.equal((await scoreNow({ game: "Bulls vs Heat", question: "Final score?" }, {}, new Date("2026-03-07T10:00:00Z"))).status, "final");
});

test("home and away wording names the same two sides", () => {
  for (const said of ["Fulham (home) vs Everton (away)", "Fulham at home to Everton", "Fulham hosted Everton", "Fulham (H) v Everton (A)"]) assert.deepEqual(teamsIn(said), ["Fulham", "Everton"]);
  assert.deepEqual(teamsIn("Everton away to Fulham, March 3, 2024"), ["Everton", "Fulham"]);
});
