import { query } from "../db.ts";
import type { Rating } from "../ratings.ts";
import { bounds } from "./ranges.ts";

/**
 * Every number on the dashboard comes from these queries. Nothing is stored twice, so nothing can disagree.
 * A question counts on the day it was sent, a call on the day it was made.
 */
export type Totals = { conversations: number; questions: number; tokens: number; cost: number };
export type Split = Record<Rating, number>;
export type Point = { at: string; questions: number; input: number; output: number; cost: number };
export type ConversationRow = {
  id: string; title: string; updatedAt: string; questions: number; tokens: number; cost: number;
  human: Split; ai: Split; waiting: number;
};
export type Dashboard = {
  totals: Totals;
  previous: Totals | null;
  /** The average for chats that still exist. A deleted chat leaves its cost behind but not its questions. */
  perQuestion: { tokens: number; cost: number } | null;
  points: Point[];
  hourly: boolean;
  topics: { name: string; count: number }[];
  outcomes: { name: string; count: number }[];
  corrected: number;
  human: Split;
  ai: Split;
  waiting: number;
  stages: { stage: string; calls: number; tokens: number; cost: number }[];
  gaps: { question: string; outcome: string; times: number; lastAt: string; conversationId: string }[];
  conversations: ConversationRow[];
};

const iso = (value: Date | string) => new Date(value).toISOString();
const split = (row: Record<string, unknown>, prefix: string): Split => ({ happy: Number(row[`${prefix}_happy`]), neutral: Number(row[`${prefix}_neutral`]), not_happy: Number(row[`${prefix}_not_happy`]) });

/** What a person said counts as Human provided. The AI's verdict counts only where nobody said anything. */
const satisfaction = (m: string) => [
  ...(["happy", "neutral", "not_happy"] as const).flatMap((r) => [
    `count(*) filter (where ${m}.feedback = '${r}')::int as human_${r}`,
    `count(*) filter (where ${m}.feedback is null and ${m}.sentiment = '${r}')::int as ai_${r}`,
  ]),
  `count(*) filter (where ${m}.feedback is null and ${m}.sentiment is null)::int as waiting`,
].join(", ");
const REPLY = "m.role = 'assistant' and coalesce(m.outcome, '') <> 'error'";

async function totalsBetween(from: Date, to: Date): Promise<Totals> {
  const [[asked], [used]] = await Promise.all([
    query<{ conversations: number; questions: number }>("select count(distinct conversation_id)::int as conversations, count(*)::int as questions from messages where role = 'user' and created_at >= $1::timestamptz and created_at < $2::timestamptz", [from.toISOString(), to.toISOString()]),
    query<{ tokens: number; cost: number }>("select coalesce(sum(input_tokens + output_tokens), 0)::float8 as tokens, coalesce(sum(cost_usd), 0)::float8 as cost from llm_calls where created_at >= $1::timestamptz and created_at < $2::timestamptz", [from.toISOString(), to.toISOString()]),
  ]);
  return { ...asked, ...used };
}

export async function getDashboard(days: number, now = new Date()): Promise<Dashboard> {
  const { from, before, step, count } = bounds(days, now);
  const since = [from.toISOString()];
  // Which hour or day a row belongs to, counted from the start of the range.
  const slot = `floor(extract(epoch from created_at - $1::timestamptz) * 1000 / ${step})::int`;
  const [totals, previous, [kept], asked, used, topics, outcomes, [corrected], [mood], stages, gaps, conversations] = await Promise.all([
    totalsBetween(from, now),
    // The same stretch of time before, up to the same hour, so half of today is not compared with all of yesterday.
    totalsBetween(before, new Date(now.getTime() - (from.getTime() - before.getTime()))),
    query<{ tokens: number; cost: number }>("select coalesce(sum(input_tokens + output_tokens), 0)::float8 as tokens, coalesce(sum(cost_usd), 0)::float8 as cost from llm_calls where conversation_id is not null and created_at >= $1::timestamptz", since),
    query<{ slot: number; n: number }>(`select ${slot} as slot, count(*)::int as n from messages where role = 'user' and created_at >= $1::timestamptz group by 1`, since),
    query<{ slot: number; input: number; output: number; cost: number }>(`select ${slot} as slot, sum(input_tokens)::float8 as input, sum(output_tokens)::float8 as output, sum(cost_usd)::float8 as cost from llm_calls where created_at >= $1::timestamptz group by 1`, since),
    query<{ name: string; count: number }>(`select coalesce(m.topic, 'Others') as name, count(*)::int as count from messages m where ${REPLY} and m.created_at >= $1::timestamptz group by 1 order by 2 desc, 1`, since),
    query<{ name: string; count: number }>("select coalesce(m.outcome, 'answered') as name, count(*)::int as count from messages m where m.role = 'assistant' and m.created_at >= $1::timestamptz group by 1 order by 2 desc, 1", since),
    query<{ n: number }>("select count(*)::int as n from messages m where m.role = 'assistant' and (m.checks->>'rewrites')::int > 0 and coalesce(m.outcome, '') <> 'blocked' and m.created_at >= $1::timestamptz", since),
    query(`select ${satisfaction("m")} from messages m where ${REPLY} and m.created_at >= $1::timestamptz`, since),
    query<Dashboard["stages"][number]>("select stage, count(*)::int as calls, sum(input_tokens + output_tokens)::float8 as tokens, sum(cost_usd)::float8 as cost from llm_calls where created_at >= $1::timestamptz group by 1 order by 4 desc", since),
    query<{ question: string; outcome: string; times: number; last_at: Date; conversation_id: string }>(
      `select question, (array_agg(outcome order by created_at desc))[1] as outcome, count(*)::int as times, max(created_at) as last_at, (array_agg(conversation_id order by created_at desc))[1] as conversation_id
       from (
         select m.outcome, m.created_at, m.conversation_id,
           (select u.content from messages u where u.conversation_id = m.conversation_id and u.role = 'user' and u.created_at < m.created_at order by u.created_at desc limit 1) as question
         from messages m where m.role = 'assistant' and m.outcome in ('not_in_kb', 'partial', 'blocked') and m.created_at >= $1::timestamptz
       ) missed where question is not null group by question order by times desc, last_at desc limit 8`,
      since,
    ),
    query<Record<string, unknown>>(
      `select c.id, c.title, max(m.created_at) as updated_at,
         count(*) filter (where m.role = 'user')::int as questions,
         ${satisfaction("m").replaceAll("filter (where ", `filter (where ${REPLY} and `)},
         (select coalesce(sum(l.input_tokens + l.output_tokens), 0)::float8 from llm_calls l where l.conversation_id = c.id) as tokens,
         (select coalesce(sum(l.cost_usd), 0)::float8 from llm_calls l where l.conversation_id = c.id) as cost
       from (select id, title, updated_at from conversations where updated_at >= $1::timestamptz order by updated_at desc limit 25) c join messages m on m.conversation_id = c.id
       group by c.id, c.title order by updated_at desc`,
      since,
    ),
  ]);

  const points = Array.from({ length: count }, (_, i): Point => {
    const calls = used.find((r) => r.slot === i);
    return { at: new Date(from.getTime() + i * step).toISOString(), questions: asked.find((r) => r.slot === i)?.n ?? 0, input: calls?.input ?? 0, output: calls?.output ?? 0, cost: calls?.cost ?? 0 };
  });
  return {
    totals,
    previous: previous.questions ? previous : null,
    perQuestion: totals.questions ? { tokens: kept.tokens / totals.questions, cost: kept.cost / totals.questions } : null,
    points,
    hourly: days === 1,
    topics,
    outcomes,
    corrected: corrected.n,
    human: split(mood, "human"),
    ai: split(mood, "ai"),
    waiting: Number(mood.waiting),
    stages,
    gaps: gaps.map((g) => ({ question: g.question, outcome: g.outcome, times: g.times, lastAt: iso(g.last_at), conversationId: g.conversation_id })),
    conversations: conversations.map((c) => ({
      id: String(c.id), title: String(c.title), updatedAt: iso(c.updated_at as Date), questions: Number(c.questions), tokens: Number(c.tokens), cost: Number(c.cost),
      human: split(c, "human"), ai: split(c, "ai"), waiting: Number(c.waiting),
    })),
  };
}

export type TranscriptLine = {
  id: string; role: "user" | "assistant"; content: string; createdAt: string; topic: string | null; outcome: string | null;
  feedback: Rating | null; sentiment: Rating | null; reason: string | null; jobs: number; tokens: number; cost: number;
};
export async function getTranscript(id: string): Promise<{ title: string; lines: TranscriptLine[]; otherCost: number } | null> {
  const [[conversation], rows, [other]] = await Promise.all([
    query<{ title: string }>("select title from conversations where id = $1", [id]),
    query<Record<string, unknown>>(
      `select m.id, m.role, m.content, m.created_at, m.topic, m.outcome, m.feedback, m.sentiment, m.sentiment_reason, case when jsonb_typeof(m.jobs) = 'array' then jsonb_array_length(m.jobs) else 0 end as jobs,
         (select coalesce(sum(l.input_tokens + l.output_tokens), 0)::float8 from llm_calls l where l.message_id = m.id) as tokens,
         (select coalesce(sum(l.cost_usd), 0)::float8 from llm_calls l where l.message_id = m.id) as cost
       from messages m where m.conversation_id = $1 order by m.created_at`,
      [id],
    ),
    query<{ cost: number }>("select coalesce(sum(cost_usd), 0)::float8 as cost from llm_calls where conversation_id = $1 and message_id is null", [id]),
  ]);
  if (!conversation) return null;
  return {
    title: conversation.title,
    otherCost: other.cost,
    lines: rows.map((r) => ({
      id: String(r.id), role: r.role as TranscriptLine["role"], content: String(r.content), createdAt: iso(r.created_at as Date), topic: r.topic as string | null, outcome: r.outcome as string | null,
      feedback: r.feedback as Rating | null, sentiment: r.sentiment as Rating | null, reason: r.sentiment_reason as string | null, jobs: Number(r.jobs), tokens: Number(r.tokens), cost: Number(r.cost),
    })),
  };
}
