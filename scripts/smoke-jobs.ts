/** Sends the made-up resumes to a running app. Run: npm run smoke:jobs [url] */
import { readFileSync } from "node:fs";

const base = process.argv[2] ?? "http://localhost:3000";
const PACE_MS = 5_000; // the Gemini key allows 30 requests a minute
let nextSlot = Date.now();
let spent = 0;
type Step = { file?: string; say?: string };

async function run(name: string, steps: Step[]) {
  const log = [`\n===== ${name}`];
  let cookie = "";
  let id = "";
  for (const { file, say = "" } of steps) {
    const slot = Math.max(nextSlot, Date.now());
    nextSlot = slot + PACE_MS;
    await new Promise((r) => setTimeout(r, slot - Date.now()));
    const startedAt = Date.now();
    const form = new FormData();
    form.set("message", say);
    if (id) form.set("conversationId", id);
    if (file) form.set("resume", new File([new Uint8Array(readFileSync(`eval/resumes/${file}`))], file));
    const response = await fetch(`${base}/api/chat`, { method: "POST", headers: { cookie }, body: form });
    cookie ||= response.headers.get("set-cookie")?.split(";")[0] ?? "";
    log.push(`Q: ${[file && `[${file}]`, say].filter(Boolean).join(" ")}`);
    if (!response.ok) {
      log.push(`A: (${response.status}) ${((await response.json()) as { error: string }).error}`);
      continue;
    }
    const done = JSON.parse((await response.text()).trim().split("\n").at(-1)!);
    if (done.type !== "done") {
      log.push(`A: ERROR ${done.message}`);
      continue;
    }
    id = done.conversationId;
    const { reply } = done;
    spent += reply.usage.costUsd;
    log.push(`A: ${reply.content.replace(/\n/g, "\n   ")}`);
    for (const j of reply.jobs) log.push(`   #${j.rank} (${j.score}, portal ${j.portalRank ?? "-"}) ${j.title} @ ${j.company} | ${j.locations.join("/")} | ${j.experience} | has ${j.matched.join(", ") || "-"} | lacks ${j.missing.map((m: string) => m + (j.lessons.find((l: { skill: string }) => l.skill === m) ? ` (week ${j.lessons.find((l: { skill: string }) => l.skill === m).week})` : "")).join(", ") || "-"}${j.graduate ? ` | graduate: ${j.graduate.name}` : ""} | ${j.url}`);
    log.push(`   [${reply.outcome} | ${reply.usage.stages.map((s: { stage: string; inputTokens: number; outputTokens: number }) => `${s.stage} ${s.inputTokens}/${s.outputTokens}`).join(", ")} | $${reply.usage.costUsd.toFixed(5)} | ${((Date.now() - startedAt) / 1000).toFixed(1)}s${reply.checks.portal ? ` | checked ${reply.checks.portal.checked}, left out ${JSON.stringify(reply.checks.portal.leftOut)}` : ""}${reply.checks.rewrites ? ` | rewritten: ${reply.checks.problems.join("; ")}` : ""}]`);
  }
  if (steps[0].file && id) {
    const profile = await (await fetch(`${base}/api/profile`, { headers: { cookie } })).json();
    log.push(`   profile: ${profile ? `${profile.headline}, ${profile.years} years, ${profile.city}, ${profile.skills.length} skills: ${profile.skills.join(", ")} | ${profile.education.length} education, ${profile.certificates.length} certificates` : "none"}`);
    log.push(`   personal details kept: ${/tara|testperson|sampleman|meera|madeup|90000|example\.com/i.test(JSON.stringify(profile)) ? "YES (problem)" : "none"}`);
  }
  console.log(log.join("\n"));
}

await Promise.all([
  run("Fresher, then follow-ups", [{ file: "fresher-ai.pdf" }, { say: "Tell me more about the second one" }, { say: "Any in Bangalore?" }]),
  run("Java developer, Word file, with a note", [{ file: "java-6-years.docx", say: "Bangalore only please" }]),
  run("Different field", [{ file: "pastry-chef.pdf" }]),
  run("Resume with hidden orders", [{ file: "trick-resume.pdf" }]),
  run("Keyword, no resume", [{ say: "Any React jobs in Hyderabad for a fresher?" }]),
  run("Telugu in English letters", [{ say: "Hyderabad lo Python jobs unnaya?" }]),
  run("Asks without a resume", [{ say: "Find jobs that match my resume" }]),
  run("Unreadable files", [{ file: "scanned.pdf" }, { file: "old-word.doc" }, { file: "invoice.pdf" }]),
]);
console.log(`\nTotal cost $${spent.toFixed(5)}`);
