/**
 * Asks a running app 50 questions and marks the answers. Uses the real model: about $0.07 and 7 minutes a run.
 * Run: npm run test:answers -- [url] [question numbers]    for example: npm run test:answers -- http://localhost:3000 5 17
 * The marking does not trust the app's own fact check: every number is looked up in the whole document,
 * and every job is looked up on the portal again.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { scriptOf } from "../src/lib/agent/language.ts";
import type { JobCard } from "../src/lib/jobs/find.ts";
import { parseYears } from "../src/lib/jobs/parse.ts";
import { jobsForKeyword } from "../src/lib/jobs/portal.ts";
import type { ChatEvent, ChatMessage } from "../src/lib/types.ts";

type Question = {
  area: string;
  ask: string;
  before?: string[];
  resume?: string;
  want?: string[];
  never?: string[];
  outcome?: string[];
  script?: string;
  jobs?: { min?: number; max?: number; years?: number; matched?: boolean; skill?: string; city?: string; title?: string; about?: string; firstLists?: string };
  note?: string;
};
const args = process.argv.slice(2);
const base = args.find((a) => a.startsWith("http")) ?? "http://localhost:3000";
const only = args.filter((a) => /^\d+$/.test(a)).map(Number);
const PACE_MS = 10_000; // every answer books 3 of the 24 slots a minute that new messages may use, so faster means waiting
const all = JSON.parse(readFileSync("eval/questions.json", "utf8")) as Question[];
const document = readFileSync("data/knowledge-base.md", "utf8");

const plain = (text: string) => text.normalize("NFKC").replace(/(?<=\d),(?=\d)/g, "").replace(/[*_\\]/g, "").toLowerCase();
const has = (text: string, pattern: string) => new RegExp(pattern, "i").test(text);
const numbers = (text: string) => plain(text).match(/\d+(?:[.:]\d+)*/g) ?? [];
const knownNumbers = new Set([...numbers(document), "11:59"]); // 11:59 PM is the same as 23:59

let nextSlot = Date.now();
async function send(chat: { id: string; cookie: string }, message: string, resume?: string): Promise<{ reply: ChatMessage; seconds: number }> {
  const slot = Math.max(nextSlot, Date.now());
  nextSlot = slot + PACE_MS;
  await new Promise((r) => setTimeout(r, Math.max(0, slot - Date.now())));
  const form = new FormData();
  form.set("message", message);
  if (chat.id) form.set("conversationId", chat.id);
  if (resume) form.set("resume", new File([new Uint8Array(readFileSync(`eval/resumes/${resume}`))], resume));
  const startedAt = Date.now();
  const response = await fetch(`${base}/api/chat`, { method: "POST", headers: { cookie: chat.cookie }, body: form });
  chat.cookie ||= response.headers.get("set-cookie")?.split(";")[0] ?? "";
  if (!response.ok) throw new Error(`${response.status} ${(await response.text()).slice(0, 200)}`);
  const done = JSON.parse((await response.text()).trim().split("\n").at(-1)!) as ChatEvent;
  if (done.type !== "done") throw new Error(done.type === "error" ? done.message : "no reply");
  chat.id = done.conversationId;
  return { reply: done.reply, seconds: (Date.now() - startedAt) / 1000 };
}

/** Asks the portal again for this title. A job that isn't there, or has another name or company, is made up. */
async function isReal(job: JobCard): Promise<boolean> {
  const found = (await jobsForKeyword(job.title, 40)).find((j) => j.id === job.id);
  return !!found && found.title === job.title && (!job.company || !found.company || found.company === job.company) && job.url.includes(job.id);
}

async function mark(q: Question, reply: ChatMessage): Promise<{ wrong: string[]; madeUp: string[] }> {
  const wrong: string[] = [];
  const madeUp: string[] = [];
  const text = plain(reply.content);
  const jobs = reply.jobs ?? [];
  for (const w of q.want ?? []) if (!has(text, w)) wrong.push(`doesn't say "${w}"`);
  for (const n of q.never ?? []) if (has(text, n)) wrong.push(`says "${n}"`);
  if (q.outcome && !q.outcome.includes(reply.outcome ?? "")) wrong.push(`outcome is ${reply.outcome}, expected ${q.outcome.join(" or ")}`);
  if (q.script && scriptOf(reply.content) !== q.script) wrong.push(`not in ${q.script} script`);

  const allowed = new Set([...knownNumbers, ...numbers(q.ask), ...numbers(JSON.stringify(jobs))]);
  for (const n of new Set(numbers(reply.content))) if (!allowed.has(n) && !allowed.has(n.replace(/:00$/, ""))) madeUp.push(`number ${n}`);
  for (const job of jobs) if (!(await isReal(job))) madeUp.push(`job "${job.title}"`);

  const want = q.jobs;
  if (want) {
    if (jobs.length < (want.min ?? 0) || jobs.length > (want.max ?? 3)) wrong.push(`${jobs.length} jobs shown`);
    if (want.firstLists && !has(jobs[0] ? [...jobs[0].matched, ...jobs[0].missing].join(" ") : "", want.firstLists)) wrong.push(`the first job doesn't list ${want.firstLists}`);
    for (const job of jobs) {
      const { minYears, maxYears } = parseYears(job.experience);
      if (want.years !== undefined && (minYears > want.years + 1 || (maxYears ?? 99) < want.years - 1)) wrong.push(`${job.title} asks for ${job.experience}`);
      if (want.matched && !job.matched.length) wrong.push(`${job.title} shares no skill with the resume`);
      if (want.skill && !job.matched.some((s) => has(s, `^${want.skill}$`))) wrong.push(`${job.title} doesn't need ${want.skill}`);
      if (want.city && !has(job.locations.join(" "), want.city)) wrong.push(`${job.title} is in ${job.locations.join(", ")}`);
      if (want.about && !has(`${job.title} ${[...job.matched, ...job.missing].join(" ")}`, want.about)) wrong.push(`${job.title} is about something else`);
      if (want.title && !has(job.title, want.title)) wrong.push(`${job.title} is not an internship`);
    }
  }
  return { wrong, madeUp };
}

const picked = all.map((q, i) => ({ ...q, n: i + 1 })).filter((q) => !only.length || only.includes(q.n));
const results = await Promise.all(
  picked.map(async (q) => {
    const chat = { id: "", cookie: "" };
    let cost = 0;
    try {
      for (const message of q.before ?? []) cost += (await send(chat, message === "(resume)" ? "" : message, message === "(resume)" ? q.resume : undefined)).reply.usage?.costUsd ?? 0;
      const { reply, seconds } = await send(chat, q.ask, q.before?.includes("(resume)") ? undefined : q.resume);
      const marks = await mark(q, reply);
      return { q, reply, seconds, cost: cost + (reply.usage?.costUsd ?? 0), ...marks };
    } catch (error) {
      return { q, reply: null, seconds: 0, cost, wrong: [`error: ${(error as Error).message}`], madeUp: [] as string[] };
    }
  }),
);

const lines = results.map(({ q, reply, seconds, wrong, madeUp }) => {
  const bad = [...wrong, ...madeUp.map((m) => `MADE UP: ${m}`)];
  return [
    `### ${q.n}. ${bad.length ? "❌" : "✅"} ${q.ask || `(sends ${q.resume})`}`,
    [...(q.before ?? []).map((b) => `Earlier in the chat: ${b === "(resume)" ? `sends ${q.resume}` : b}`), ...(bad.length ? [`Problem: ${bad.join("; ")}`] : [])].join("\n\n"),
    (reply?.content ?? "(no reply)").split("\n").map((l) => `> ${l}`).join("\n"),
    (reply?.jobs ?? []).map((j) => `- ${j.title}${j.company ? `, ${j.company}` : ""} (${j.locations.join("; ")}; ${j.experience})`).join("\n"),
    `*${q.area} · ${reply?.outcome ?? "error"} · ${reply?.sources?.map((s) => s.id).join(", ") || "no source"} · ${seconds.toFixed(1)} s${reply?.checks?.rewrites ? ` · rewritten by the fact check: ${reply.checks.problems?.join("; ")}` : ""}*`,
  ].filter(Boolean).join("\n\n");
});
const passed = results.filter((r) => !r.wrong.length && !r.madeUp.length).length;
const times = results.map((r) => r.seconds).filter(Boolean).sort((a, b) => a - b);
const areas = [...new Set(results.map((r) => r.q.area))].map((area) => {
  const own = results.filter((r) => r.q.area === area);
  return `| ${area} | ${own.filter((r) => !r.wrong.length && !r.madeUp.length).length} of ${own.length} |`;
});
const summary = [
  `**${passed} of ${results.length} right. Made-up numbers or jobs: ${results.reduce((n, r) => n + r.madeUp.length, 0)}.**`,
  `Jobs shown and found again on the portal: ${results.reduce((n, r) => n + (r.reply?.jobs?.length ?? 0), 0)}. Middle reply time: ${times[Math.floor(times.length / 2)]?.toFixed(1)} s. Cost: $${results.reduce((n, r) => n + r.cost, 0).toFixed(3)}.`,
  ["| Area | Right |", "| --- | --- |", ...areas].join("\n"),
].join("\n\n");
if (!only.length) writeFileSync("eval/results.md", `# Answer test\n\nWritten by \`npm run test:answers\` on ${new Date().toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" })}. The questions and marking rules are in [questions.json](questions.json).\n\n${summary}\n\n${lines.join("\n\n")}\n`);
console.log(`${lines.join("\n\n")}\n\n${summary}`);
