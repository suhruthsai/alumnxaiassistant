/** Every tunable number and secret name in one place. Secrets are read on the server only. */
function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set. Copy .env.example to .env.local and fill it in.`);
  return value;
}

export const env = {
  geminiKey: () => required("GEMINI_FDE_TALENT_HUNT_KEY"),
  geminiBaseUrl: () => required("GEMINI_BASE_URL"),
  jobsMcpUrl: () => required("ALUMNX_MCP_URL"),
  /** Not set on a laptop: the app then uses a local PGlite database in .data/. */
  databaseUrl: () => process.env.DATABASE_URL?.trim() || null,
};

export const models = {
  chat: "gemini-3.1-flash-lite",
  /** Used only when the main model keeps failing. */
  chatBackup: "gemini-3.5-flash-lite",
  embedding: "gemini-embedding-2",
} as const;

export const EMBEDDING_DIMENSIONS = 768;

/** US dollars per million tokens. Output includes thinking tokens. */
export const prices: Record<string, { input: number; output: number }> = {
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.5 },
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-embedding-2": { input: 0.2, output: 0 },
};

export const limits = {
  messageChars: 1000,
  messagesPerMinute: 8,
  messagesPerDay: 80,
  /** For everyone behind one address together, because clearing cookies makes a new visitor. */
  addressPerMinute: 20,
  addressPerDay: 100,
  /** The app stops calling Gemini for the day after this, so one visitor cannot use up the credit. */
  dailySpendUsd: Number(process.env.DAILY_SPEND_LIMIT_USD ?? 0.12),
  /** The hunt key allows 30. Two are kept free for scripts and clock differences. A bigger key only needs this setting changed. */
  geminiPerMinute: Number(process.env.GEMINI_REQUESTS_PER_MINUTE ?? 28),
  /** Earlier messages sent with each question. */
  historyMessages: 8,
  chunksPerAnswer: 4,
};

export const contact = {
  whatsapp: "+91 99490 14298",
  email: "support@alumnx.com",
};
