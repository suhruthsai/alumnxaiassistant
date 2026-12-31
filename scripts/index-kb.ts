/**
 * Builds the search index and loads it into the database.
 * Results are cached in data/kb-index.json by content hash: only changed chunks cost anything,
 * and a new deployment loads the file without calling Gemini at all.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { embed, generate, type Trace } from "../src/lib/gemini.ts";
import { chunkText, splitKnowledgeBase, type Chunk } from "../src/lib/kb/split.ts";
import { loadIndex, type IndexedChunk } from "../src/lib/kb/store.ts";

const CACHE = "data/kb-index.json";
const CALL_GAP_MS = 2_150; // the key allows 30 requests a minute
const QUESTIONS = 6;
const INSTRUCTION =
  "For each passage, write 6 short questions a visitor would really ask that this passage answers.\n" +
  "Questions 1 to 3 are exact. The most important facts come first: if the passage states a price, the first question asks how much that named program costs; if it states a start date, length, timing, place or person, a question asks for that. Name the program or thing, never 'it'.\n" +
  "Questions 4 to 6 are broad. They ask for what the whole passage is about, the way someone who has never seen it types in a chat: simple, short, general words, without names or terms that only the passage uses. Use the words people use for the topic, such as cost, fee, duration, online, timings, apply, syllabus, skills, how to become, where to start, placed, reviews.\n" +
  "Never ask something the passage does not answer.";
// The instruction is part of the hash, so changing it rebuilds the index.
const hash = (c: Chunk) => createHash("sha256").update(INSTRUCTION + chunkText(c)).digest("hex").slice(0, 16);

const chunks = splitKnowledgeBase(readFileSync("data/knowledge-base.md", "utf8"));
const cached = new Map<string, IndexedChunk>(
  existsSync(CACHE) ? (JSON.parse(readFileSync(CACHE, "utf8")) as IndexedChunk[]).map((c) => [c.hash, c]) : [],
);
const trace: Trace = [];
let nextSlot = Date.now();
const slot = async () => {
  const wait = nextSlot - Date.now();
  nextSlot = Math.max(nextSlot, Date.now()) + CALL_GAP_MS;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
};

async function likelyQuestions(batch: Chunk[]): Promise<Map<string, string[]>> {
  await slot();
  const response = await generate(
    trace,
    "index",
    [{ role: "user", parts: [{ text: batch.map((c) => `[${c.id}] ${chunkText(c)}`).join("\n\n") }] }],
    {
      systemInstruction: INSTRUCTION,
      responseMimeType: "application/json",
      responseJsonSchema: {
        type: "array",
        items: {
          type: "object",
          properties: { id: { type: "string" }, questions: { type: "array", items: { type: "string" }, minItems: QUESTIONS, maxItems: QUESTIONS } },
          required: ["id", "questions"],
        },
      },
      maxOutputTokens: 5000,
    },
  );
  return new Map((JSON.parse(response.text!) as { id: string; questions: string[] }[]).map((r) => [r.id.replace(/\W/g, ""), r.questions]));
}

const todo = chunks.filter((c) => !cached.has(hash(c)));
const questions = new Map<string, string[]>();
const batches = Array.from({ length: Math.ceil(todo.length / 10) }, (_, i) => todo.slice(i * 10, i * 10 + 10));
await Promise.all(batches.map(async (b) => (await likelyQuestions(b)).forEach((q, id) => questions.set(id, q))));

const index = await Promise.all(
  chunks.map(async (c): Promise<IndexedChunk> => {
    const key = hash(c);
    const hit = cached.get(key);
    if (hit) return { ...hit, ...c, hash: key };
    const q = questions.get(c.id) ?? [];
    await slot();
    return { ...c, hash: key, questions: q, embedding: await embed(trace, "index", `${chunkText(c)}\n${q.join("\n")}`) };
  }),
);

writeFileSync(CACHE, `[\n${index.map((c) => JSON.stringify({ ...c, embedding: c.embedding.map((v) => Number(v.toFixed(6))) })).join(",\n")}\n]\n`);
await loadIndex(index);
const missing = index.filter((c) => c.questions.length !== QUESTIONS).map((c) => c.id);
console.log(`${index.length} chunks loaded, ${todo.length} newly indexed, ${trace.length} calls, about $${trace.reduce((s, t) => s + t.costUsd, 0).toFixed(5)}`);
if (missing.length) console.log("No likely questions for:", missing.join(", "));
process.exit(0);
