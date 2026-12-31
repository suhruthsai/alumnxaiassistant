import { query, type Query } from "../db.ts";
import type { Chunk } from "./split.ts";

export type IndexedChunk = Chunk & { hash: string; questions: string[]; embedding: number[] };

/** Replaces the whole index, so a chunk removed from the Knowledge Base cannot linger. */
export async function loadIndex(chunks: IndexedChunk[], run: Query = query) {
  await run(
    `insert into kb_chunks (id, position, path, body, questions, embedding)
     select c->>'id', (c->>'position')::int, c->>'path', c->>'body', c->>'questions', (c->>'embedding')::vector
     from jsonb_array_elements($1::text::jsonb) c
     on conflict (id) do update set position = excluded.position, path = excluded.path, body = excluded.body,
       questions = excluded.questions, embedding = excluded.embedding`,
    [JSON.stringify(chunks.map((c) => ({ ...c, questions: c.questions.join("\n"), embedding: JSON.stringify(c.embedding) })))],
  );
  await run("delete from kb_chunks where position > $1", [chunks.length]);
}
