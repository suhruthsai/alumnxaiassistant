import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkReply, stripCitations } from "../src/lib/agent/check.ts";
import { redact } from "../src/lib/agent/redact.ts";
import { estimateTokens, chunkText, MAX_TOKENS, splitKnowledgeBase } from "../src/lib/kb/split.ts";

const kb = splitKnowledgeBase(readFileSync("data/knowledge-base.md", "utf8"));
const holding = (text: string) => kb.find((c) => c.body.includes(text))!;
const fees = holding("₹20,060");
const dates = holding("18 Jan to 26 Feb 2027");
const passages = [fees, dates];
const facts = (reply: string, user = "How much is it and when does it start?") => checkReply(reply, passages, user).facts;
const style = (reply: string, user = "How much is it?") => checkReply(reply, passages, user).style;

test("accepts correct facts in any format", () => {
  assert.deepEqual(facts(`It runs from 18 January to 26 February 2027 [${dates.id}]. Standard is ₹20,060 incl. GST [${fees.id}].`), []);
  assert.deepEqual(facts(`Starts January 18, 2027, Monday to Friday, 9 to 10 PM IST [${dates.id}].`), []);
  assert.deepEqual(facts(`The program is 6 weeks, live with Vijender [${dates.id}].`), []);
});

test("stops the made-up facts from the guide's sample chat", () => {
  assert.match(facts(`It takes 12 weeks [${dates.id}].`).join(), /12/);
  assert.match(facts(`The next cohort starts on Jan 19, 2027 [${dates.id}].`).join(), /19/);
});

test("stops right numbers used wrongly", () => {
  assert.match(facts(`It starts on 26 January 2027 [${dates.id}].`).join(), /date 26 jan/);
  assert.match(facts(`The fee is ₹18 [${fees.id}].`).join(), /amount/);
});

test("stops made-up fees, people, links and chunk ids", () => {
  assert.ok(facts(`Standard is ₹19,999 [${fees.id}].`).length);
  assert.ok(facts(`Classes are taught by Rahul Sharma [${dates.id}].`).length);
  assert.ok(facts(`Pay at alumnx-pay.com [${fees.id}].`).length);
  assert.ok(facts("Standard is ₹20,060 incl. GST [c999].").length);
});

test("checks Telugu and Hindi replies too", () => {
  assert.deepEqual(facts(`ఫీజు ₹20,060 incl. GST [${fees.id}]. 18 Jan 2027 న మొదలవుతుంది [${dates.id}].`, "ఫీజు ఎంత?"), []);
  assert.ok(facts(`फीस ₹२१,००० है [${fees.id}]।`, "फीस कितनी है?").length);
});

test("asks for a rewrite when GST, script or source is missing", () => {
  assert.match(style(`Standard is ₹20,060 [${fees.id}].`).join(), /GST/);
  assert.match(style(`ఫీజు ₹20,060 incl. GST [${fees.id}].`, "fee entha?").join(), /English letters/);
  assert.match(style("Standard is ₹20,060 incl. GST.").join(), /chunk id/);
  assert.deepEqual(style(`Fee ₹20,060 incl. GST undi [${fees.id}].`, "fee entha?"), []);
});

test("removes citation marks before the user sees the reply", () => {
  assert.equal(stripCitations("[partial] The fee is ₹20,060 [c11, c12]. Ask us [c6]."), "The fee is ₹20,060. Ask us.");
  assert.equal(stripCitations("Live 9 to 10 PM [c12], [c13]."), "Live 9 to 10 PM.");
});

test("stops claims that it contacted the team", () => {
  assert.ok(facts("I have shared your details with our support team so they can look into this.").length);
  assert.ok(facts("I've forwarded your complaint to the team.").length);
  assert.deepEqual(facts("Sorry about that. Please message the team on WhatsApp at +91 99490 14298."), []);
  assert.deepEqual(facts("I can share the support team's contact details."), []);
});

test("removes personal contact details but keeps Alumnx's", () => {
  assert.equal(redact("I am at a.b@mail.com or +91 98765 43210"), "I am at [email removed] or [phone removed]");
  assert.equal(redact("Is +91 99490 14298 or support@alumnx.com right? Fee ₹1,25,000 in 2026 or 2027"), "Is +91 99490 14298 or support@alumnx.com right? Fee ₹1,25,000 in 2026 or 2027");
});

test("splitting keeps every fee with its plan and respects the size limit", () => {
  assert.ok(kb.every((c) => estimateTokens(chunkText(c)) <= MAX_TOKENS));
  assert.match(fees.body, /Placement Support\. Who it is for: .*Fee \(per participant\): ₹25,000 incl\. GST/);
  assert.equal(kb.filter((c) => /^Week: Week \d/.test(c.body)).length, 6);
  assert.ok(!kb.some((c) => /\*\*|\\|:----/.test(c.body)), "no markdown left over");
});

test("lets a reply repeat the user's own graduation year or place, but not a date they claim", () => {
  assert.deepEqual(facts("You graduate in 2031, so it may not suit you.", "I will graduate in 2031. Can I join?"), []);
  assert.deepEqual(facts("For 87th place there is no prize.", "What does the 87th person get?"), []);
  assert.match(facts("Yes, it starts on 4 July.", "It starts on 4th July, right?").join(), /4 jul/);
  assert.match(facts("Yes, it starts in 2031.", "Does it start in 2031?").join(), /2031/);
});

test("checks dates after a day name, times of day and amounts in words", () => {
  const source = [{ id: "c1", path: "Hunt", body: "Submit by Sunday, 3 January. Live 7:30 to 8 PM IST. The fee is ₹20,060 incl. GST. 30 seats, 7 weeks." }];
  const facts = (reply: string) => checkReply(`${reply} [c1]`, source, "").facts;
  for (const right of ["Submit by Sunday 3 January.", "Submit by 3 January.", "It is live from 7:30 PM to 8:00 PM.", "It is live 7:30-8 PM.", "It costs 20,060 rupees incl. GST."]) assert.deepEqual(facts(right), [], right);
  for (const wrong of ["Submit by Sunday 7 January.", "It is live at 8 AM.", "It costs 30 rupees.", "Ramesh teaches it."]) assert.ok(facts(wrong).length, wrong);
});

test("never lets a promise of a job through, but allows saying there is none", () => {
  const source = [{ id: "c1", path: "Jobs", body: "We do not guarantee a job. What we do guarantee is the work." }];
  const facts = (reply: string) => checkReply(`${reply} [c1]`, source, "").facts;
  for (const wrong of ["Yes, we guarantee you a job.", "Placement is assured after the course.", "You will definitely get a job."]) assert.ok(facts(wrong).length, wrong);
  for (const right of ["We do not guarantee a job.", "No, a job isn't guaranteed.", "What we do guarantee is the work."]) assert.deepEqual(facts(right), [], right);
});
