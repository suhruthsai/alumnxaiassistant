import { contact } from "../config.ts";
import { isBudgetUsedUp, isRateLimit } from "../gemini.ts";
import type { AgentReply } from "./run.ts";

const SORRY = "Sorry, I couldn't get an answer just now. Please try again in a minute.";
const BUSY = "Many people are asking questions right now. Please send that again in a minute.";
/** Waiting a minute won't help here, so this one points to people instead. */
const NO_CREDIT = `Sorry, my AI credit is used up for now, so I can't answer questions. The Alumnx team can still help you:\nWhatsApp: ${contact.whatsapp}\nEmail: ${contact.email}`;

/** What the user reads when no answer could be made: the true reason, and what to do next. */
export function failedReply(error?: unknown): AgentReply {
  const content = isBudgetUsedUp(error) ? NO_CREDIT : isRateLimit(error) ? BUSY : SORRY;
  return { content, outcome: "error", topic: "Others", sources: [], jobs: [], checks: { verified: 0, rewrites: 0, problems: [] } };
}
