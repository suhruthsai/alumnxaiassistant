import { readFileSync } from "node:fs";
import { chunkText, estimateTokens, splitKnowledgeBase } from "../src/lib/kb/split.ts";

const chunks = splitKnowledgeBase(readFileSync("data/knowledge-base.md", "utf8"));
const sizes = chunks.map((c) => estimateTokens(chunkText(c)));
console.log(`${chunks.length} chunks, average ${Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length)} tokens, largest ${Math.max(...sizes)}`);
for (const [i, c] of chunks.entries()) console.log(`${c.id.padEnd(4)} ${String(sizes[i]).padStart(4)}  ${c.path}  |  ${c.body.replace(/\n/g, " / ").slice(0, 110)}`);
