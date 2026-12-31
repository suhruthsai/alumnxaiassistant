/** Prepares an online database in one step: creates the tables and loads the Knowledge Base. Safe to run again. Calls no AI. */
import { readFileSync } from "node:fs";
import { env } from "../src/lib/config.ts";
import { query } from "../src/lib/db.ts";
import { loadIndex, type IndexedChunk } from "../src/lib/kb/store.ts";

if (!env.databaseUrl()) throw new Error("DATABASE_URL is not set. The local database needs no setup.");
await query(readFileSync("db/schema.sql", "utf8"));
const chunks = JSON.parse(readFileSync("data/kb-index.json", "utf8")) as IndexedChunk[];
await loadIndex(chunks);
console.log(`Tables ready, ${chunks.length} passages loaded.`);
process.exit(0);
