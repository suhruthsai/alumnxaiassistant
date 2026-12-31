import type { JobCard } from "./jobs/find.ts";
import type { Rating } from "./ratings.ts";
import type { Outcome, Source, Stage } from "./agent/run.ts";

/** Shapes shared by the server and the browser. */
export type StageUsage = { stage: string; model: string; inputTokens: number; outputTokens: number; costUsd: number; latencyMs: number; estimated: boolean };
export type Usage = { inputTokens: number; outputTokens: number; costUsd: number; stages: StageUsage[] };
/** What the chat shows about an uploaded file. The file and its name are not kept. */
export type Attachment = { kind: "PDF" | "Word"; bytes: number };
export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  topic?: string | null;
  outcome?: Outcome | null;
  sources?: Source[];
  jobs?: JobCard[];
  attachment?: Attachment | null;
  checks?: { portal?: { checked: number; leftOut: Record<string, number> }; searchedFor?: string; verified?: number; rewrites?: number; problems?: string[] };
  feedback?: Rating | null;
  usage?: Usage;
};
export type ConversationSummary = { id: string; title: string; updatedAt: string; preview: string };
export type ChatEvent =
  | { type: "stage"; stage: Stage }
  | { type: "done"; conversationId: string; userMessage: ChatMessage; reply: ChatMessage }
  | { type: "error"; message: string };
