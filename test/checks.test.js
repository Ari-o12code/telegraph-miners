import assert from "node:assert/strict";
import { test } from "node:test";
import { findWeaknesses, looksLikeSource } from "../miners/audit/patterns.js";
import { judgeDesign } from "../miners/audit/designs.js";
import { audit } from "../miners/audit/review.js";
import { accountIn, judgeAccount } from "../miners/bots/account.js";
import { checkCopy } from "../miners/copies/compare.js";
import { detectFraud } from "../miners/fraud/detect.js";
import { SCHEMES } from "../miners/fraud/schemes.js";
import { moderate } from "../miners/moderation/review.js";

test("fraud: names the scheme and leaves ordinary messages alone", async () => {
  const seen = async (subject) => { const { verdict, fraud_type: type } = await detectFraud({ subject }); return [verdict, type]; };
  assert.deepEqual(await seen("Our supplier emailed that its bank account has changed and wants invoice 88 paid to the new one today"), ["likely fraud", "business email compromise"]);
  assert.deepEqual(await seen("Invest now, guaranteed returns of 5% daily, and earn a bonus when you recruit new members"), ["likely fraud", "investment fraud"]);
  assert.deepEqual(await seen("Hi Tom, are we still on for lunch on Friday?"), ["no clear sign of fraud", null]);
  assert.match((await detectFraud({ subject: "What is a Ponzi scheme?" })).answer, /^Ponzi is a form of investment fraud/);
  assert.ok(SCHEMES.every(({ how, stop, signs }) => how && stop && signs.every(([weight]) => weight > 0 && weight < 1)));
});

test("bots: reads the account and weighs what is said about it", async () => {
  assert.equal(accountIn("Is @news@mastodon.social automated?").name, "news");
  assert.equal(accountIn("https://github.com/octocat").name, "octocat");
  assert.equal(accountIn("An X account that posts a lot"), null);
  assert.equal((await judgeAccount({ account: "An X account posts 600 times a day, follows 4,000 and has 9 followers" })).is_bot, true);
  assert.equal((await judgeAccount({ account: "An X account opened in 2012 that posts twice a week and jokes with friends in long threads" })).is_bot, false);
});

test("copies: tells copies, rewordings, credited quotes and unrelated texts apart", async () => {
  const source = "The river rose quickly after the storm and flooded the lower fields before dawn.";
  const seen = async (text) => (await checkCopy({ text, source })).verdict;
  assert.equal(await seen(source), "plagiarism");
  assert.match(await seen("After the storm the river rose fast, and the lower fields were flooded before dawn."), /plagiarism$/);
  assert.equal(await seen(`As Ada Obi wrote, "${source}" (Obi, 2019).`), "quoted with credit");
  assert.equal(await seen("My aunt sells woven baskets at the market on Tuesdays."), "no plagiarism found");
  assert.equal((await checkCopy({ text: `Original: ${source} Submitted: ${source}` })).plagiarized, true);
});

test("moderation: flags harm and leaves reports of it alone", async () => {
  assert.deepEqual((await moderate({ text: "I am going to find you and hurt you" })).categories, ["threat of violence"]);
  assert.equal((await moderate({ text: "Buy cheap followers now, click here" })).flagged, true);
  assert.equal((await moderate({ text: "The article reports how a town stopped hate and violence" })).flagged, false);
  assert.match((await moderate({ text: "Is this comment appropriate? \"Lovely garden, well done\"" })).answer, /^Yes\./);
});

test("audit: patterns see calls whose result is ignored and money sent first", () => {
  const code = "pragma solidity ^0.4.19; contract A { mapping(address=>uint) rewards; function take(uint n) public { if(msg.sender.call.value(n)()) { rewards[msg.sender] -= n; } } function pay(address to) public { to.send(1); } }";
  const titles = findWeaknesses(code).map(({ title }) => title).join("; ");
  assert.equal(looksLikeSource(code), true);
  assert.equal(looksLikeSource("Audit the contract at 0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984 on Ethereum"), false);
  assert.match(titles, /reentrancy/);
  assert.match(titles, /low-level call is ignored/);
});

test("audit: a design told in words is judged without a model", () => {
  const weak = (text) => { const { safe, findings } = judgeDesign(text); return [safe, findings[0]]; };
  assert.deepEqual(weak("The vault pays the user with a low-level call and only afterwards sets the balance to zero."), [false, "high: Reentrancy"]);
  assert.deepEqual(weak("A proxy's initialize function has no modifier, so anyone can call it."), [false, "critical: Unprotected initializer"]);
  assert.deepEqual(weak("The lending pool reads the spot price from one Uniswap pair."), [false, "high: Price manipulation"]);
  assert.deepEqual(weak("The fee is worked out with a division before a multiplication, so small trades pay zero."), [false, "medium: Rounding or precision loss"]);
  assert.equal(judgeDesign("Withdraw is nonReentrant and sets the balance to zero before the external call.").safe, true);
  assert.equal(judgeDesign("Upgrades go through a 4-of-7 multisig and a 48 hour timelock.").safe, true);
  assert.match(judgeDesign("Our club issues points for good attendance.").answer, /An audit of it should check/);
});

test("audit: a design still gets an answer when the model is out", async () => {
  const ai = { run: async () => { throw new Error("4006: out of neurons"); } };
  const { answer, risk_level: risk } = await audit({ contract: "The raffle picks its winner from the block hash and timestamp." }, ai);
  assert.equal(risk, "high");
  assert.match(answer, /^Predictable randomness/);
});

test("fraud: recruiting pay and passed-on overpayments are named", async () => {
  const club = await detectFraud({ subject: "A trading club pays 2% a day and a commission for every person I sign up." });
  assert.equal(club.verdict, "likely fraud");
  assert.match(club.signals.join(), /new members/);
  assert.ok(club.subject && club.summary);
  const car = await detectFraud({ subject: "The bank transfer for my used car came through $450 too high, and the buyer asks me to send the surplus to his shipping agent." });
  assert.equal(car.fraud_type, "overpayment fraud");
});

test("audit: a general question about a weakness keeps its risk fields", async () => {
  const ai = { run: async () => ({ choices: [{ message: { content: JSON.stringify({ general: true, answer: "Reentrancy lets a receiver call back before the balance changes." }) } }] }) };
  const said = await audit({ contract: "How does a reentrancy attack drain a vault that pays before it updates the balance?" }, ai);
  assert.equal(said.risk_level, "high");
  assert.match(said.answer, /call back/);
});
