import assert from "node:assert/strict";
import { test } from "node:test";
import type { Turnstile } from "../src/lib/slots.ts";

// A fresh database in memory, with the same schema as the real one.
process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
const { query } = await import("../src/lib/db.ts");
const { deleteConversation, limitReached, saveFeedback, saveUserMessage, spentToday } = await import("../src/lib/store.ts");
const { getDashboard, getTranscript } = await import("../src/lib/dashboard/analytics.ts");
const { bookAnswer, returnSlots, waitForSlot } = await import("../src/lib/slots.ts");
const { bounds } = await import("../src/lib/dashboard/ranges.ts");
const { rateReply, readFeelings } = await import("../src/lib/agent/sentiment.ts");

const one = async (sql: string, params: unknown[] = []) => (await query<{ id: string }>(sql, params))[0].id;
const user = await one("insert into users (token_hash) values ('a') returning id");
const stranger = await one("insert into users (token_hash) values ('b') returning id");
const now = new Date();
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();

async function chat(title: string, days: number, replies: { outcome?: string; topic?: string; feedback?: string; sentiment?: string; question?: string }[]) {
  const id = await one("insert into conversations (user_id, title) values ($1, $2) returning id", [user, title]);
  const ids: string[] = [];
  for (const [i, r] of replies.entries()) {
    const at = (ms: number) => new Date(new Date(ago(days)).getTime() - 60_000 + i * 1000 + ms).toISOString();
    await query("insert into messages (conversation_id, role, content, created_at) values ($1, 'user', $2, $3)", [id, r.question ?? `Question ${i}`, at(0)]);
    const reply = await one("insert into messages (conversation_id, role, content, outcome, topic, feedback, sentiment, created_at) values ($1, 'assistant', 'Reply', $2, $3, $4, $5, $6) returning id", [id, r.outcome ?? "answered", r.topic ?? "Others", r.feedback ?? null, r.sentiment ?? null, at(500)]);
    await query("insert into llm_calls (conversation_id, message_id, stage, model, input_tokens, output_tokens, cost_usd, latency_ms, created_at) values ($1, $2, 'write_reply', 'm', 100, 20, 0.001, 5, $3)", [id, reply, at(400)]);
    ids.push(reply);
  }
  await query("update conversations set updated_at = $2 where id = $1", [id, ago(days)]);
  return { id, ids };
}

const first = await chat("Fees", 0, [
  { topic: "Admission & Cohorts", feedback: "happy", sentiment: "not_happy" },
  { topic: "Admission & Cohorts", sentiment: "neutral" },
  { outcome: "not_in_kb", question: "Do you have a hostel?" },
  { outcome: "error" },
]);
await chat("Older", 3, [{ topic: "Job Opportunities", outcome: "jobs", feedback: "not_happy" }, { outcome: "not_in_kb", question: "Do you have a hostel?" }]);
await chat("Last week", 10, [{}]);

test("adds up questions, tokens and cost for the chosen days only", async () => {
  const week = await getDashboard(7, now);
  assert.deepEqual({ ...week.totals, cost: week.totals.cost.toFixed(4) }, { conversations: 2, questions: 6, tokens: 720, cost: "0.0060", deletedTokens: 0, deletedCost: 0 });
  assert.equal(week.previous?.questions, 1);
  assert.equal(week.points.length, 7);
  assert.equal(week.points.reduce((n, p) => n + p.questions, 0), 6);
  assert.equal(week.points.reduce((n, p) => n + p.input + p.output, 0), 720);
  assert.equal((await getDashboard(30, now)).totals.questions, 7);
});

test("keeps what people said apart from what the AI judged", async () => {
  const { human, ai, waiting } = await getDashboard(7, now);
  assert.deepEqual(human, { happy: 1, neutral: 0, not_happy: 1 });
  // The first reply also has an AI verdict, but a person rated it, so only the person counts.
  assert.deepEqual(ai, { happy: 0, neutral: 1, not_happy: 0 });
  assert.equal(waiting, 2); // the two "hostel" replies; the error is not counted
});

test("lists what the document could not answer, once per question", async () => {
  const { gaps, topics } = await getDashboard(7, now);
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].question, "Do you have a hostel?");
  assert.equal(gaps[0].times, 2);
  assert.deepEqual(topics.find((t) => t.name === "Admission & Cohorts"), { name: "Admission & Cohorts", count: 2 });
});

test("shows each conversation with its own numbers", async () => {
  const { conversations } = await getDashboard(7, now);
  assert.deepEqual(conversations.map((c) => [c.title, c.questions, c.tokens]), [["Fees", 4, 480], ["Older", 2, 240]]);
  assert.deepEqual(conversations[0].human, { happy: 1, neutral: 0, not_happy: 0 });
  assert.equal((await getTranscript(first.id))?.lines.length, 8);
  assert.equal(await getTranscript(stranger), null);
});

test("only the owner can rate a reply, and can take the rating back", async () => {
  assert.equal(await saveFeedback(stranger, first.ids[1], "happy"), false);
  assert.equal(await saveFeedback(user, first.ids[1], "happy"), true);
  assert.equal((await getDashboard(7, now)).human.happy, 2);
  assert.equal(await saveFeedback(user, first.ids[1], null), true);
  assert.equal((await getDashboard(7, now)).ai.neutral, 1);
});

test("a new message makes the AI judge the reply before it again, but leaves people's ratings alone", async () => {
  const { id, ids } = await chat("Comes back", 40, [{ sentiment: "neutral" }, { sentiment: "neutral" }]);
  await saveUserMessage(id, "Thanks!");
  assert.deepEqual((await getTranscript(id))!.lines.filter((l) => l.role === "assistant").map((l) => l.sentiment), ["neutral", null]);
  await saveFeedback(user, ids[1], "not_happy");
  await saveUserMessage(id, "Bye");
  assert.equal((await getTranscript(id))!.lines.find((l) => l.id === ids[1])?.feedback, "not_happy");
  await deleteConversation(user, id);
});

test("a new database already knows the Alumnx document", async () => {
  const [row] = await query<{ n: number; empty: number }>("select count(*)::int as n, count(*) filter (where embedding is null)::int as empty from kb_chunks");
  assert.ok(row.n > 40);
  assert.equal(row.empty, 0);
});

test("deleting a chat keeps its cost, so the daily limit cannot be reset", async () => {
  const before = await spentToday();
  assert.equal(await deleteConversation(user, first.id), true);
  assert.equal(await spentToday(), before);
  const week = await getDashboard(7, now);
  // Its four questions are gone, so its tokens are shown apart. Otherwise the average per question would be too high.
  const { tokens, questions, deletedTokens, cost, deletedCost } = week.totals;
  assert.deepEqual({ tokens, questions, deletedTokens }, { tokens: 240, questions: 2, deletedTokens: 480 });
  assert.deepEqual([cost.toFixed(4), deletedCost.toFixed(4)], ["0.0020", "0.0040"]);
  // The daily chart still has everything that was spent.
  assert.equal(week.points.reduce((n, p) => n + p.input + p.output, 0), tokens + deletedTokens);
});

test("days start at midnight in India", () => {
  const { from, before } = bounds(7, new Date("2027-01-02T20:00:00Z")); // already 3 January in India
  assert.equal(from.toISOString(), "2026-12-27T18:30:00.000Z");
  assert.equal(before.toISOString(), "2026-12-20T18:30:00.000Z");
  assert.equal(bounds(1).count, 24);
});

test("an AI verdict needs proof in that very message", () => {
  const read = (...messages: object[]) => readFeelings(JSON.stringify({ messages }), ["Thanks a lot!", "ఇది తప్పు సమాధానం"]);
  assert.deepEqual(read({ number: 1, feeling: "happy", quote: "thanks a lot", reason: "Said  thanks" }).get(0), { rating: "happy", reason: "Said thanks" });
  assert.equal(read({ number: 2, feeling: "not_happy", quote: "తప్పు సమాధానం" }).get(1)?.rating, "not_happy");
  for (const quote of ["", "this is awful", "hank", "తప్పు"]) assert.equal(read({ number: 1, feeling: "not_happy", quote }).get(0)?.rating, "neutral");
  assert.equal(read({ number: 9, feeling: "neutral" }, { number: 2, feeling: "delighted" }, null as never).size, 0);
  assert.equal(readFeelings("not json", ["Hi"]).size, 0);
});

test("a reply is rated by the user's reaction to it", () => {
  const [happy, neutral, angry] = (["happy", "neutral", "not_happy"] as const).map((rating) => ({ rating, reason: "x" }));
  assert.equal(rateReply(neutral, happy).rating, "happy");
  assert.equal(rateReply(neutral, angry).rating, "not_happy");
  assert.equal(rateReply(angry, happy).rating, "happy"); // won back
  assert.equal(rateReply(angry, undefined).rating, "not_happy"); // complained and left
  assert.equal(rateReply(happy, undefined).rating, "neutral");
});

test("the queue never lets more than the limit through in a minute", async () => {
  const take = async (count: number, patience: number) => (await query<{ wait_ms: number }>("select wait_ms from take_gemini_slots($1::int, 6, $2::int)", [count, patience])).map((r) => r.wait_ms);
  const booked = async () => (await query<{ n: number }>("select count(*)::int as n from gemini_slots"))[0].n;
  await query("delete from gemini_slots");
  assert.deepEqual(await Promise.all([take(3, 0), take(3, 0)]), [[0, 0, 0], [0, 0, 0]]);
  assert.deepEqual(await take(3, 1_000), [], "the third answer would have to wait a minute");
  assert.equal(await booked(), 6, "and a refused answer books nothing");
  const waits = await take(3, 65_000);
  assert.ok(waits.length === 3 && waits.every((wait) => wait > 58_000 && wait <= 63_000));
});

test("an answer uses its booked slots first and gives back the rest", async () => {
  await query("delete from gemini_slots");
  const answer: Turnstile = {};
  await bookAnswer(answer);
  await waitForSlot(answer);
  assert.equal(answer.slots?.length, 2);
  await returnSlots(answer);
  assert.equal((await query<{ n: number }>("select count(*)::int as n from gemini_slots"))[0].n, 1);
});

test("message limits survive deleted chats, new cookies and requests at the same moment", async () => {
  const guest = async () => await one("insert into users (token_hash) values (gen_random_uuid()::text) returning id");
  const person = await guest();
  const burst = await Promise.all(Array.from({ length: 20 }, () => limitReached(null, async () => person)));
  assert.equal(burst.filter((refusal) => refusal === null).length, 8);
  await query("delete from conversations where user_id = $1", [person]);
  assert.match((await limitReached(null, async () => person))!, /very quickly/);
  const fresh = await Promise.all(Array.from({ length: 40 }, () => limitReached("one address", guest)));
  assert.equal(fresh.filter((refusal) => refusal === null).length, 20);
  assert.equal(await limitReached("another address", guest), null);
});
