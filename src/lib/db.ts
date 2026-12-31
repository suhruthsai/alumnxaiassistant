import { readFileSync } from "node:fs";
import { join } from "node:path";
import { env } from "./config.ts";

/**
 * One small query function over two databases that speak the same SQL:
 *  - DATABASE_URL set: Supabase Postgres
 *  - otherwise: PGlite, a real Postgres that runs inside Node, saved in .data/
 */
type Row = Record<string, unknown>;
export type Query = <T = Row>(sql: string, params?: unknown[]) => Promise<T[]>;

async function connect(): Promise<Query> {
  const url = env.databaseUrl();
  if (url) {
    const { default: postgres } = await import("postgres");
    // Supabase's transaction pooler supports neither prepared statements nor several queries in flight on one
    // connection. Without max_pipeline: 1, parallel queries can hang or get each other's rows.
    const local = ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
    const sql = postgres(url, { prepare: false, max_pipeline: 1, max: 5, idle_timeout: 20, ssl: local ? false : "require", onnotice: () => {} });
    return async <T,>(text: string, params: unknown[] = []) => (await sql.unsafe(text, params as never[])) as unknown as T[];
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { vector } = await import("@electric-sql/pglite-pgvector");
  const db = await PGlite.create({ dataDir: process.env.PGLITE_DIR ?? join(process.cwd(), ".data"), extensions: { vector } });
  await db.exec(readFileSync(join(process.cwd(), "db/schema.sql"), "utf8"));
  const run: Query = async <T,>(text: string, params: unknown[] = []) => (await db.query<T>(text, params)).rows;
  // Without this, someone who skips "npm run kb:index" gets an app that looks fine and knows nothing.
  const [{ n }] = await run<{ n: number }>("select count(*)::int as n from kb_chunks");
  if (!n) {
    const { loadIndex } = await import("./kb/store.ts");
    await loadIndex(JSON.parse(readFileSync(join(process.cwd(), "data/kb-index.json"), "utf8")), run);
  }
  return run;
}

// Kept on globalThis so hot reload in development does not open the local database twice.
const store = globalThis as { __db?: Promise<Query> };

export const query: Query = async (sql, params) => {
  store.__db ??= connect().catch((error) => {
    store.__db = undefined;
    throw error;
  });
  return (await store.__db)(sql, params);
};
