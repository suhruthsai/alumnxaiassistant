/** Measures whether the passage that holds the answer is in the top 4. Run: npm run test:search */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Trace } from "../src/lib/gemini.ts";
import { searchKnowledgeBase, vectors, type SearchMode } from "../src/lib/kb/search.ts";

const read = (file: string) => JSON.parse(readFileSync(file, "utf8")) as { q: string; need: string | string[] }[];
// The second list is worded the way people really type: short, no company name, different words from the Knowledge Base.
// The third list was written before the index was changed. The indexing instruction was not adjusted to it.
const lists = { "clear questions": read("eval/search-questions.json"), "everyday questions": read("eval/search-questions-everyday.json"), "unseen questions": read("eval/search-questions-unseen.json") };
const trace: Trace = [];
// Question vectors never change, so only new questions wait for the 30-a-minute limit.
const CACHE = "node_modules/.cache/question-vectors.json";
if (existsSync(CACHE)) for (const [q, v] of JSON.parse(readFileSync(CACHE, "utf8"))) vectors.set(q, v);
let queued = 0;
const modes: SearchMode[] = process.argv.includes("--free") ? ["keyword"] : ["both", "keyword"];
for (const mode of modes) for (const [name, cases] of Object.entries(lists)) {
  const misses: string[] = [];
  let first = 0;
  let third = 0;
  await Promise.all(
    cases.map(async ({ q, need }) => {
      if (mode !== "keyword" && !vectors.has(q.toLowerCase())) await new Promise((r) => setTimeout(r, queued++ * 2100));
      const found = await searchKnowledgeBase(trace, q, mode);
      const rank = found.findIndex((p) => [need].flat().some((words) => `${p.path}\n${p.body}`.includes(words)));
      if (rank === 0) first++;
      if (rank >= 0 && rank < 3) third++;
      if (rank < 0) misses.push(`${q}  ->  got ${found.map((p) => p.id).join(", ")}`);
    }),
  );
  console.log(`${name}, ${mode}: ${cases.length - misses.length} of ${cases.length} in the top 4, ${third} in the top 3, ${first} in first place`);
  misses.forEach((m) => console.log("  missed:", m));
}
mkdirSync("node_modules/.cache", { recursive: true });
writeFileSync(CACHE, JSON.stringify([...vectors]));
console.log(`cost about $${trace.reduce((s, t) => s + t.costUsd, 0).toFixed(6)}`);
process.exit(0);
