import { GoogleGenAI, ThinkingLevel, type Content, type GenerateContentConfig, type GenerateContentResponse } from "@google/genai";
import { EMBEDDING_DIMENSIONS, env, models, prices } from "./config.ts";
import { BusyError, waitForSlot, type Turnstile } from "./slots.ts";

/** One model call: the unit every cost figure in the app is added up from. */
export type LlmCall = {
  stage: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimated: boolean;
  costUsd: number;
  latencyMs: number;
};
/** Collects the calls made while answering one message, and carries the slots booked for it. */
export type Trace = LlmCall[] & Turnstile;

let client: GoogleGenAI | null = null;
const gemini = () =>
  (client ??= new GoogleGenAI({
    apiKey: env.geminiKey(),
    httpOptions: { baseUrl: env.geminiBaseUrl(), timeout: 25_000 },
  }));

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The key has no credit left. Google's side also calls this a 429, but waiting a minute doesn't help. */
export const isBudgetUsedUp = (error: unknown) => /budget/i.test((error as Error | undefined)?.message ?? "");

/** Worth trying again: rate limits, a busy upstream, or a dropped connection. A used-up budget is not. */
function isTemporary(error: unknown): boolean {
  if (isBudgetUsedUp(error)) return false;
  const { status } = error as { status?: number };
  return status === undefined || status === 429 || status >= 500;
}

/** True when the shared key is full: no slot of our own, or Google's side said no. */
export const isRateLimit = (error: unknown) => error instanceof BusyError || ((error as { status?: number } | undefined)?.status === 429 && !isBudgetUsedUp(error));

/** Every try waits for its own slot, so trying again can never push the key over its limit. */
async function withRetry<T>(trace: Trace, run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      await waitForSlot(trace);
      return await run();
    } catch (error) {
      if (error instanceof BusyError || !isTemporary(error) || attempt >= 2) throw error;
      await sleep((isRateLimit(error) ? 8_000 : 1_000) + Math.random() * 500);
    }
  }
}

function record(trace: Trace, stage: string, model: string, startedAt: number, input: number, output: number, estimated: boolean) {
  const price = prices[model];
  trace.push({
    stage,
    model,
    inputTokens: input,
    outputTokens: output,
    estimated,
    costUsd: (input * price.input + output * price.output) / 1_000_000,
    latencyMs: Date.now() - startedAt,
  });
}

export async function generate(
  trace: Trace,
  stage: string,
  contents: Content[],
  config: GenerateContentConfig,
): Promise<GenerateContentResponse> {
  const call = async (model: string) => {
    const startedAt = Date.now();
    const response = await gemini().models.generateContent({
      model,
      contents,
      config: { temperature: 0.2, maxOutputTokens: 1024, thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL }, ...config },
    });
    const usage = response.usageMetadata;
    record(trace, stage, model, startedAt, usage?.promptTokenCount ?? 0, (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0), !usage);
    return response;
  };
  try {
    return await withRetry(trace, () => call(models.chat));
  } catch (error) {
    // The backup model shares the same rate limit, so it only helps when the main model is down.
    if (!isTemporary(error) || isRateLimit(error)) throw error;
    await waitForSlot(trace);
    return call(models.chatBackup);
  }
}

export async function embed(trace: Trace, stage: string, text: string): Promise<number[]> {
  return withRetry(trace, async () => {
    const startedAt = Date.now();
    const response = await gemini().models.embedContent({
      model: models.embedding,
      contents: text,
      config: { outputDimensionality: EMBEDDING_DIMENSIONS },
    });
    const values = response.embeddings?.[0]?.values;
    if (values?.length !== EMBEDDING_DIMENSIONS) throw new Error(`Expected ${EMBEDDING_DIMENSIONS} dimensions, got ${values?.length}`);
    // This endpoint returns no token count, so the cost row is marked as an estimate.
    record(trace, stage, models.embedding, startedAt, Math.ceil(text.length / 4), 0, true);
    return values;
  });
}
