/** Checks the AI judge against chats labelled by hand. Uses the real model: about $0.003 a run. */
import { readFileSync } from "node:fs";
import type { Line } from "../src/lib/agent/sentiment.ts";
import type { Trace } from "../src/lib/gemini.ts";

// Its own empty database, so it can run while the app is open.
process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
const { judge } = await import("../src/lib/agent/sentiment.ts");

type Chat = { name: string; chat: { user: string; assistant: string; expect: string }[] };
const chats = JSON.parse(readFileSync("eval/sentiment-chats.json", "utf8")) as Chat[];
const trace: Trace = [];
let right = 0;
let all = 0;

async function check({ name, chat }: Chat) {
  const lines = chat.flatMap((turn, i): Line[] => [{ id: `u${i}`, role: "user", content: turn.user }, { id: `a${i}`, role: "assistant", content: turn.assistant }]);
  const verdicts = await judge(trace, lines, new Set(chat.map((_, i) => `a${i}`)));
  for (const [i, turn] of chat.entries()) {
    const got = verdicts.find((v) => v.id === `a${i}`);
    all++;
    if (got?.rating === turn.expect) right++;
    else console.log(`WRONG  ${name}, reply ${i + 1}: expected ${turn.expect}, got ${got?.rating ?? "nothing"} (${got?.reason ?? ""})`);
  }
}
// Three at a time stays well under the key's 30 requests a minute.
for (let i = 0; i < chats.length; i += 3) await Promise.all(chats.slice(i, i + 3).map(check));
console.log(`${right} of ${all} right. Cost $${trace.reduce((n, c) => n + c.costUsd, 0).toFixed(5)}`);
process.exit(right === all ? 0 : 1);
