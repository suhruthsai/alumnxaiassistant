import { after } from "next/server";
import { z } from "zod";
import { addressOf } from "@/lib/address.ts";
import { redact } from "@/lib/agent/redact.ts";
import { judgeQuietChats } from "@/lib/agent/sentiment.ts";
import { runAgent, type AgentReply } from "@/lib/agent/run.ts";
import { limits } from "@/lib/config.ts";
import { isRateLimit, type Trace } from "@/lib/gemini.ts";
import { getProfile, saveProfile } from "@/lib/resume/profile.ts";
import { MAX_BYTES, readResume, ResumeError } from "@/lib/resume/read.ts";
import { forgetOldEnquiries } from "@/lib/enquiries.ts";
import { ensureUserId } from "@/lib/session.ts";
import { bookAnswer, returnSlots } from "@/lib/slots.ts";
import { createConversation, forgetOldCounts, getHistory, limitReached, ownsConversation, saveReply, saveUserMessage } from "@/lib/store.ts";
import type { Attachment, ChatEvent } from "@/lib/types.ts";

export const maxDuration = 180; // a reply may have to wait for a free slot on the shared key
/** No new waiting after this, so the user gets an honest "busy" and the server never stops half way. */
const ANSWER_WITHIN_MS = 120_000;

const Body = z.object({
  conversationId: z.uuid().nullish(),
  message: z.string().trim().max(limits.messageChars),
});
const RESUME_LINE = "Here is my resume. Which jobs fit me?";

/** A plain message is JSON. A message with a resume is a form. */
async function readRequest(request: Request): Promise<{ body: unknown; file: File | null }> {
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) return { body: await request.json(), file: null };
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES + 20_000) throw new ResumeError("That file is over 4 MB. Please send a smaller one.");
  const form = await request.formData();
  const file = form.get("resume");
  return { body: { conversationId: form.get("conversationId") || null, message: form.get("message") ?? "" }, file: file instanceof File ? file : null };
}

const failed: AgentReply = {
  content: "Sorry, I couldn't get an answer just now. Please try again in a minute.",
  outcome: "error",
  topic: "Others",
  sources: [],
  jobs: [],
  checks: { verified: 0, rewrites: 0, problems: [] },
};

const BUSY = "Many people are asking questions right now. Please send that again in a minute.";

const refuse = (message: string, status: number) => Response.json({ error: message }, { status });

/**
 * Streams progress as one JSON object per line. The reply itself arrives in one piece,
 * because it must pass the fact check before the user sees any of it.
 */
export async function POST(request: Request) {
  let input;
  try {
    input = await readRequest(request);
  } catch (error) {
    return refuse(error instanceof ResumeError ? error.message : "I couldn't read that message. Please try again.", 400);
  }
  const { file } = input;
  const body = Body.safeParse(input.body);
  if (!body.success || (!body.data.message && !file)) return refuse(`Please send a message of up to ${limits.messageChars} characters.`, 400);

  let user: Promise<string> | undefined;
  const thisUser = () => (user ??= ensureUserId());
  const limit = await limitReached(addressOf(request), thisUser);
  if (limit) return refuse(limit, 429);
  const userId = await thisUser();

  let resume: string | undefined;
  let attachment: Attachment | null = null;
  if (file) {
    try {
      const read = await readResume(new Uint8Array(await file.arrayBuffer()));
      resume = read.text;
      attachment = { kind: read.kind, bytes: file.size };
    } catch (error) {
      if (!(error instanceof ResumeError)) throw error;
      return refuse(error.message, 422);
    }
  }
  const typed = !!body.data.message;
  const message = typed ? redact(body.data.message) : RESUME_LINE;
  let conversationId = body.data.conversationId ?? null;
  if (conversationId && !(await ownsConversation(userId, conversationId))) return refuse("That conversation was not found.", 404);
  const history = conversationId ? await getHistory(conversationId) : [];
  conversationId ??= await createConversation(userId, message);
  const id = conversationId;
  const userMessage = await saveUserMessage(id, message, attachment);

  after(judgeQuietChats);
  after(forgetOldCounts);
  after(forgetOldEnquiries);
  // Keeps the server running until the reply is saved, even if the user closes the tab.
  const saved = Promise.withResolvers<void>();
  after(() => saved.promise);
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: ChatEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // The user closed the tab. Keep going, so the reply is there when they come back.
        }
      };
      const trace: Trace = [];
      trace.deadline = Date.now() + ANSWER_WITHIN_MS;
      try {
        const answer = async () => {
          await bookAnswer(trace);
          return runAgent({
            message,
            history,
            trace,
            resume,
            typed,
            profile: await getProfile(userId),
            saveProfile: (profile) => saveProfile(userId, profile),
            onStage: (stage) => send({ type: "stage", stage }),
          });
        };
        const reply = await answer()
          .catch((error) => {
            console.error("Agent failed:", (error as Error).message);
            return isRateLimit(error) ? { ...failed, content: BUSY } : failed;
          })
          .finally(() => returnSlots(trace).catch(() => {}));
        send({ type: "done", conversationId: id, userMessage, reply: await saveReply(id, reply, trace) });
      } catch (error) {
        console.error("Could not save the reply:", (error as Error).message);
        send({ type: "error", message: failed.content });
      }
      saved.resolve();
      try {
        controller.close();
      } catch {}
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
