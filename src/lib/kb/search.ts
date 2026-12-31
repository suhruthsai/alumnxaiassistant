import { limits } from "../config.ts";
import { query } from "../db.ts";
import { embed, type Trace } from "../gemini.ts";

export type Passage = { id: string; path: string; body: string };
export type SearchMode = "both" | "meaning" | "keyword";

/** Standard constant for Reciprocal Rank Fusion: stops one list's first place from deciding everything. */
const RRF_K = 60;
const CANDIDATES = 12;
/** People rarely use the document's own words, so meaning counts double. Keyword search settles exact names. Measured with npm run test:search. */
const WEIGHT = { meaning: 2, keyword: 1 };

/** The Knowledge Base writes "TA" and people write "teaching assistant". Neither search can guess that these are the same. */
const inBothForms = (question: string) => question.replace(/\bteaching assistants?\b(?! \(TA)/gi, "$& (TA)").replace(/\bTAs?\b(?!\))/g, "$& (teaching assistant)");

/** The same questions come up again and again. Remembering their vectors saves a request and its cost. */
export const vectors = new Map<string, number[]>();
async function vectorFor(trace: Trace, question: string): Promise<number[]> {
  const key = question.toLowerCase().trim();
  const known = vectors.get(key);
  if (known) return known;
  const vector = await embed(trace, "search", question);
  if (vectors.size >= 500) vectors.delete(vectors.keys().next().value!);
  vectors.set(key, vector);
  return vector;
}

const byMeaning = (vector: number[]) =>
  query<Passage>("select id, path, body from kb_chunks order by embedding <=> $1::vector limit $2", [JSON.stringify(vector), CANDIDATES]);

/**
 * Any matching word counts, and rare words count more. Postgres ranks every word equally, so without the
 * rarity weight "fee" is drowned out by "AI FDE Accelerator", which appears in dozens of passages.
 * The four numbers weigh (unused), body, likely questions and heading: chosen with npm run test:search.
 */
const byKeyword = (question: string) =>
  query<Passage>(
    `with words as (
       select quote_literal(lexeme)::tsquery as word from unnest(to_tsvector('english', $1))
     ), hits as (
       select c.id, w.word, ts_rank('{0.1, 0.4, 0.6, 0.6}', c.tsv, w.word, 1) as score from words w join kb_chunks c on c.tsv @@ w.word
     ), rarity as (
       select word, ln(1 + (select count(*) from kb_chunks)::float / count(*)) as weight from hits group by word
     ), ranked as (
       select id, sum(score * weight) as score from hits join rarity using (word) group by id
     )
     select c.id, c.path, c.body from ranked r join kb_chunks c using (id) order by r.score desc, c.position limit $2`,
    [question, CANDIDATES],
  );

/** Two-part questions are searched part by part, so "fee and timings" finds both. Costs only the extra passages. */
export async function searchAll(trace: Trace, questions: string[]): Promise<Passage[]> {
  const top = questions.length === 1 ? limits.chunksPerAnswer : 3;
  const found = await Promise.all(questions.map((q) => searchKnowledgeBase(trace, q, "both", top)));
  return [...new Map(found.flat().map((p) => [p.id, p])).values()];
}

export async function searchKnowledgeBase(trace: Trace, asked: string, mode: SearchMode = "both", top = limits.chunksPerAnswer) {
  const question = inBothForms(asked);
  const [meaning, keyword] = await Promise.all([
    mode === "keyword"
      ? []
      : vectorFor(trace, question)
          .then(byMeaning)
          .catch((error) => {
            // Keyword search alone still finds most answers, so a failed embedding must not fail the reply.
            console.error("Meaning search failed:", (error as Error).message);
            return [] as Passage[];
          }),
    mode === "meaning" ? [] : byKeyword(question),
  ]);

  const scores = new Map<string, { passage: Passage; score: number }>();
  for (const [list, weight] of [[meaning, WEIGHT.meaning], [keyword, WEIGHT.keyword]] as const) {
    list.forEach((passage, rank) => {
      const entry = scores.get(passage.id) ?? { passage, score: 0 };
      entry.score += weight / (RRF_K + rank + 1);
      scores.set(passage.id, entry);
    });
  }
  return [...scores.values()].sort((a, b) => b.score - a.score).slice(0, top).map((entry) => entry.passage);
}
