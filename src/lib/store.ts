import type { AgentReply, Turn } from "./agent/run.ts";
import { limits } from "./config.ts";
import { query } from "./db.ts";
import type { Trace } from "./gemini.ts";
import type { Rating } from "./ratings.ts";
import type { Attachment, ChatMessage, ConversationSummary, StageUsage, Usage } from "./types.ts";

/** Every function takes the user id and filters by it, so nobody can open someone else's chat. */

type MessageRow = {
  id: string;
  role: "user" | "assistant";
  content: string;
  topic: string | null;
  outcome: ChatMessage["outcome"];
  sources: ChatMessage["sources"];
  checks: ChatMessage["checks"];
  jobs: ChatMessage["jobs"];
  attachment: Attachment | null;
  feedback: Rating | null;
  created_at: Date | string;
};
type CallRow = { message_id: string; stage: string; model: string; input_tokens: number; output_tokens: number; cost_usd: string; latency_ms: number; estimated: boolean };

const iso = (value: Date | string) => new Date(value).toISOString();
const json = <T,>(value: T | string): T => (typeof value === "string" ? (JSON.parse(value) as T) : value);

const toMessage = (row: MessageRow, usage?: Usage): ChatMessage => ({
  id: row.id,
  role: row.role,
  content: row.content,
  createdAt: iso(row.created_at),
  attachment: row.attachment && json(row.attachment),
  ...(row.role === "assistant" && { topic: row.topic, outcome: row.outcome, sources: json(row.sources ?? []), jobs: json(row.jobs ?? []), checks: json(row.checks ?? {}), feedback: row.feedback, usage }),
});

function addUp(stages: StageUsage[]): Usage {
  const sum = (key: "inputTokens" | "outputTokens" | "costUsd") => stages.reduce((total, s) => total + s[key], 0);
  return { inputTokens: sum("inputTokens"), outputTokens: sum("outputTokens"), costUsd: sum("costUsd"), stages };
}

export async function listConversations(userId: string): Promise<ConversationSummary[]> {
  const rows = await query<{ id: string; title: string; updated_at: Date; preview: string | null }>(
    `select c.id, c.title, c.updated_at,
       (select left(m.content, 90) from messages m where m.conversation_id = c.id order by m.created_at desc limit 1) as preview
     from conversations c where c.user_id = $1 order by c.updated_at desc limit 50`,
    [userId],
  );
  return rows.map((r) => ({ id: r.id, title: r.title, updatedAt: iso(r.updated_at), preview: r.preview ?? "" }));
}

export async function ownsConversation(userId: string, id: string): Promise<boolean> {
  return (await query("select 1 from conversations where id = $1 and user_id = $2", [id, userId])).length > 0;
}

export async function getMessages(userId: string, conversationId: string): Promise<ChatMessage[] | null> {
  if (!(await ownsConversation(userId, conversationId))) return null;
  const [messages, calls] = await Promise.all([
    query<MessageRow>("select id, role, content, topic, outcome, sources, checks, jobs, attachment, feedback, created_at from messages where conversation_id = $1 order by created_at", [conversationId]),
    query<CallRow>("select message_id, stage, model, input_tokens, output_tokens, cost_usd, latency_ms, estimated from llm_calls where conversation_id = $1 order by id", [conversationId]),
  ]);
  const byMessage = Map.groupBy(calls, (c) => c.message_id);
  return messages.map((m) =>
    toMessage(
      m,
      addUp(
        (byMessage.get(m.id) ?? []).map((c) => ({
          stage: c.stage,
          model: c.model,
          inputTokens: c.input_tokens,
          outputTokens: c.output_tokens,
          costUsd: Number(c.cost_usd),
          latencyMs: c.latency_ms,
          estimated: c.estimated,
        })),
      ),
    ),
  );
}

export async function getHistory(conversationId: string): Promise<Turn[]> {
  const rows = await query<Turn & { jobs: ChatMessage["jobs"] }>(
    "select role, content, jobs from messages where conversation_id = $1 and coalesce(outcome, '') <> 'error' order by created_at desc limit $2",
    [conversationId, limits.historyMessages],
  );
  return rows.reverse().map(({ role, content, jobs }) => {
    const cards = json(jobs ?? []);
    return { role, content, ...(cards.length && { shownJobs: cards }) };
  });
}

export async function createConversation(userId: string, firstMessage: string): Promise<string> {
  const title = firstMessage.length > 48 ? `${firstMessage.slice(0, 47).trimEnd()}…` : firstMessage;
  const [row] = await query<{ id: string }>("insert into conversations (user_id, title) values ($1, $2) returning id", [userId, title]);
  return row.id;
}

export async function saveUserMessage(conversationId: string, content: string, attachment: Attachment | null = null): Promise<ChatMessage> {
  // This message is the user's reaction to the reply before it, so an earlier AI verdict on that reply is out of date.
  await query(
    `update messages set sentiment = null, sentiment_reason = null, judged_at = null, judge_tries = 0
     where feedback is null and id = (select id from messages where conversation_id = $1 and role = 'assistant' order by created_at desc limit 1)`,
    [conversationId],
  );
  const [row] = await query<MessageRow>("insert into messages (conversation_id, role, content, attachment) values ($1, 'user', $2, $3::text::jsonb) returning *", [conversationId, content, attachment && JSON.stringify(attachment)]);
  await query("update conversations set updated_at = now() where id = $1", [conversationId]);
  return toMessage(row);
}

/** Saves the reply and one cost row for every model call it took. */
export async function saveReply(conversationId: string, reply: AgentReply, trace: Trace): Promise<ChatMessage> {
  const [row] = await query<MessageRow>(
    `insert into messages (conversation_id, role, content, topic, outcome, sources, checks, jobs)
     values ($1, 'assistant', $2, $3, $4, $5::text::jsonb, $6::text::jsonb, $7::text::jsonb) returning *`,
    [conversationId, reply.content, reply.topic, reply.outcome, JSON.stringify(reply.sources), JSON.stringify(reply.checks), JSON.stringify(reply.jobs)],
  );
  await saveCalls(conversationId, row.id, trace);
  return toMessage(row, addUp(trace));
}

export async function saveCalls(conversationId: string, messageId: string | null, trace: Trace): Promise<void> {
  if (!trace.length) return;
  // Reading the chat from its table gives null if the user deleted it meanwhile. The cost is still counted.
  await query(
    `insert into llm_calls (conversation_id, message_id, stage, model, input_tokens, output_tokens, estimated, cost_usd, latency_ms)
     select (select id from conversations where id = $1::uuid), (select id from messages where id = $2::uuid), t->>'stage', t->>'model', (t->>'inputTokens')::int, (t->>'outputTokens')::int,
       (t->>'estimated')::boolean, (t->>'costUsd')::numeric, (t->>'latencyMs')::int
     from jsonb_array_elements($3::text::jsonb) t`,
    [conversationId, messageId, JSON.stringify(trace)],
  );
}

/** The person's own rating. It has its own column, so it always counts more than the AI's guess. */
export async function saveFeedback(userId: string, messageId: string, feedback: Rating | null): Promise<boolean> {
  const rows = await query(
    `update messages m set feedback = $3, feedback_at = case when $3::text is null then null else now() end
     from conversations c where c.id = m.conversation_id and c.user_id = $1 and m.id = $2 and m.role = 'assistant' returning m.id`,
    [userId, messageId, feedback],
  );
  return rows.length > 0;
}

export async function spentToday(): Promise<number> {
  const [row] = await query<{ usd: string }>("select coalesce(sum(cost_usd), 0) as usd from llm_calls where created_at > now() - interval '1 day'");
  return Number(row.usd);
}

export async function deleteConversation(userId: string, id: string): Promise<boolean> {
  return (await query("delete from conversations where id = $1 and user_id = $2 returning id", [id, userId])).length > 0;
}

/** Counts this message for one visitor or address, and says which limit it breaks, if any. */
export async function countMessage(who: string, perMinute: number, perDay: number): Promise<"minute" | "day" | null> {
  const rows = await query<{ period: "minute" | "day"; n: number }>(
    `insert into message_counts (who, period, starts) values ($1, 'day', date_trunc('day', now())), ($1, 'minute', date_trunc('minute', now()))
     on conflict (who, period, starts) do update set n = message_counts.n + 1 returning period, n`,
    [who],
  );
  const count = (period: string) => rows.find((r) => r.period === period)!.n;
  return count("minute") > perMinute ? "minute" : count("day") > perDay ? "day" : null;
}

/** Returns a message for the user when a limit is reached, otherwise null. The address goes first, so a flood creates no users. */
export async function limitReached(address: string | null, userId: () => Promise<string>): Promise<string | null> {
  if ((await spentToday()) >= limits.dailySpendUsd) return "The assistant has reached its limit for today. Please try again later.";
  const broken = (address && (await countMessage(address, limits.addressPerMinute, limits.addressPerDay))) || (await countMessage(await userId(), limits.messagesPerMinute, limits.messagesPerDay));
  if (broken === "minute") return "You're sending messages very quickly. Please wait a minute and try again.";
  if (broken === "day") return "You've reached today's message limit. Please come back tomorrow.";
  return null;
}

export const forgetOldCounts = () => query("delete from message_counts where starts < now() - interval '2 days'");
