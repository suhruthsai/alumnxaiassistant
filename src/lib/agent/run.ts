import { FunctionCallingConfigMode, type Content } from "@google/genai";
import { contact, limits } from "../config.ts";
import { generate, type Trace } from "../gemini.ts";
import { searchAll, type Passage } from "../kb/search.ts";
import { describeJob, type JobCard, type JobWish } from "../jobs/find.ts";
import { extractProfile, profileSummary, type Profile } from "../resume/profile.ts";
import { citiesNamed } from "../jobs/places.ts";
import { mentions } from "../jobs/skills.ts";
import { ResumeError } from "../resume/read.ts";
import { checkReply, stripCitations } from "./check.ts";
import { explainJob, replyWithJobs, wrongReason } from "./jobs-reply.ts";
import { dontKnow, replyStyle, scriptOf } from "./language.ts";
import { systemPrompt } from "./prompt.ts";
import { asTopic, shownJobTool, toolDeclarations, type Topic } from "./tools.ts";

export type Stage = "reading" | "jobs" | "thinking" | "searching" | "writing" | "checking";
export type Outcome = "answered" | "partial" | "not_in_kb" | "small_talk" | "contact" | "blocked" | "error" | "jobs" | "no_jobs";
export type Source = { id: string; path: string; body: string };
/** shownJobs: the job cards under an earlier reply, so "tell me about the second one" works. */
export type Turn = { role: "user" | "assistant"; content: string; shownJobs?: JobCard[] };
export type AgentInput = {
  message: string;
  history: Turn[];
  trace: Trace;
  onStage?: (stage: Stage) => void;
  /** Text of a resume attached to this message, already without personal details. */
  resume?: string;
  /** False when the message is only the default line that goes with an attached file. */
  typed?: boolean;
  profile: Profile | null;
  saveProfile: (profile: Profile) => Promise<void>;
};
export type AgentReply = {
  content: string;
  outcome: Outcome;
  topic: Topic;
  sources: Source[];
  jobs: JobCard[];
  checks: { portal?: { checked: number; leftOut: Record<string, number> }; searchedFor?: string; verified: number; rewrites: number; problems: string[] };
};


/** Searches for the sentences that contain something the passages do not show, and returns passages not seen yet. */
async function lookUp(trace: Trace, reply: string, evidence: Passage[]): Promise<Passage[]> {
  const doubtful = reply.split(/(?<=[.!?।])\s+|\n+/).filter((sentence) => checkReply(sentence, evidence, "", "", false).facts.length).map(stripCitations).slice(0, 2);
  if (!doubtful.length) return [];
  return (await searchAll(trace, doubtful)).filter((p) => !evidence.some((known) => known.id === p.id)).slice(0, 4);
}

/** One message: choose a tool, run it, write the reply, check it in code, rewrite once if needed. */
export async function runAgent(input: AgentInput): Promise<AgentReply> {
  const { message, history, trace, onStage = () => {} } = input;
  let { profile } = input;
  const jobsReply = (wish: JobWish) => replyWithJobs({ message, history, trace, onStage, wish, profile });
  if (input.resume) {
    onStage("reading");
    try {
      profile = await extractProfile(trace, input.resume);
    } catch (error) {
      if (!(error instanceof ResumeError)) throw error;
      return { content: error.message, outcome: "no_jobs", topic: "Job Opportunities", sources: [], jobs: [], checks: { verified: 0, rewrites: 0, problems: [] } };
    }
    await input.saveProfile(profile);
    if (!input.typed) return jobsReply({});
  }
  const script = scriptOf(message);
  const contents: Content[] = [
    ...history.slice(-limits.historyMessages).map((turn): Content => ({ role: turn.role === "user" ? "user" : "model", parts: [{ text: turn.shownJobs ? `${turn.content}\n\n[Jobs shown to the user]\n${turn.shownJobs.map(describeJob).join("\n")}` : turn.content }] })),
    { role: "user", parts: [{ text: message }] },
  ];

  const shownJobs = history.findLast((turn) => turn.shownJobs)?.shownJobs;
  const tools = [{ functionDeclarations: shownJobs ? [...toolDeclarations, shownJobTool] : toolDeclarations }];
  onStage("thinking");
  const only = (name: string) => ({ functionCallingConfig: { mode: FunctionCallingConfigMode.ANY, allowedFunctionNames: [name] } });
  let choice = await generate(trace, "choose_tool", contents, { systemInstruction: systemPrompt, tools, ...(input.resume && { toolConfig: only("search_jobs_by_resume") }) });
  let call = choice.functionCalls?.[0];

  if (!call) {
    const text = stripCitations(choice.text ?? "");
    const check = checkReply(text, [], message);
    if (text && !check.facts.length && !check.style.length) {
      return { content: text, outcome: "small_talk", topic: "Others", sources: [], jobs: [], checks: { verified: 0, rewrites: 0, problems: [] } };
    }
    // It tried to state a fact without looking it up, so make it look it up.
    choice = await generate(trace, "choose_tool", contents, {
      systemInstruction: systemPrompt,
      tools,
      toolConfig: only("search_knowledge_base"),
    });
    call = choice.functionCalls?.[0];
  }

  if (call?.name === "explain_shown_job" && shownJobs) {
    const job = shownJobs.find((j) => j.rank === Number(call.args?.position)) ?? shownJobs[0];
    return explainJob({ message, history, trace, onStage, job, profile });
  }
  if (call?.name === "search_jobs_by_resume" || call?.name === "search_jobs_by_keyword") {
    const { keyword, role, city, years, remoteOnly, internshipsOnly } = (call.args ?? {}) as Record<string, unknown>;
    const word = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 60) : undefined);
    // "internships" is a kind of job, not a skill. With a saved resume, match on the resume instead.
    const onlyKind = /^(?:remote|intern(?:ship)?s?|jobs?|\s)+$/i.test(word(keyword) ?? "");
    const byKeyword = call.name === "search_jobs_by_keyword" && !(profile && onlyKind);
    return jobsReply({
      keyword: byKeyword ? (word(keyword) ?? "AI") : undefined,
      internshipsOnly: internshipsOnly === true || /\bintern(?:ship)?s?\b/i.test(word(keyword) ?? ""),
      role: word(role),
      // The model passes the city on. If it ever forgets, the city is read from the message itself.
      city: word(city) ?? (citiesNamed(message).join(", ") || undefined),
      years: typeof years === "number" ? years : undefined,
      remoteOnly: remoteOnly === true || /\bremote\b/i.test(word(keyword) ?? ""),
    });
  }

  const args = (call?.args ?? {}) as { questions?: unknown; topic?: string };
  const topic = asTopic(args.topic);
  const wantsPerson = call?.name === "share_contact";
  const asks = Array.isArray(args.questions) ? args.questions.filter((q): q is string => typeof q === "string" && !!q.trim()).slice(0, 3) : [];
  const questions = asks.length ? asks : [message];
  // "How do I become an FDE?" finds what the job is, but the steps are in another section that never says "FDE".
  if (/\b(become|becoming|roadmap|get into|move into|switch(?:ing)? (?:to|into)|where (?:do|should) i start)\b/i.test(questions.join(" ")) && !/\bhunt\b/i.test(`${message} ${questions.join(" ")}`) && questions.length < 3) {
    questions.push("What are the steps to become an AI engineer?");
  }
  const question = questions.join(" / ");

  let passages: Passage[] = [];
  let evidence: Passage[] = [];
  if (!wantsPerson) {
    onStage("searching");
    passages = await searchAll(trace, questions);
  }

  const jobsSeen = history.flatMap((turn) => turn.shownJobs ?? []);
  // "What should I learn next?" deserves an answer about this person, not about everyone.
  const gaps = [...new Set(jobsSeen.flatMap((job) => (job.personal ? [...job.lessons.map((l) => `${l.skill} (taught in Week ${l.week} of the AI FDE Accelerator)`), ...job.missing.filter((s) => !job.lessons.some((l) => l.skill === s))] : [])))].slice(0, 6);
  const wantsToLearn = /\b(learn|skills?|improve|upskill|prepare|gaps?)\b|nerchuk|seekh|నేర్చ|నైపుణ్య|सीख|स्किल/i.test(message);
  const aboutUser = profile && (topic === "Career Guidance" || wantsToLearn) ? `${profileSummary(profile)}${gaps.length ? ` Skills that jobs shown to them list and their resume does not: ${gaps.join(", ")}.` : ""}` : null;

  onStage("writing");
  // The advice may name the jobs they were shown. Only the names: a number in a job title proves nothing about Alumnx.
  const jobNames = jobsSeen.map((job) => `${job.title} ${job.company ?? ""}`.replace(/\d+/g, " ")).join(". ");
  evidence = aboutUser ? [...passages, { id: "user", path: "", body: `${aboutUser} ${jobNames}` }] : passages;
  const result = wantsPerson ? { contact, note: "Nothing was sent to the team. The user has to contact them." } : { chunks: passages.map((p) => ({ id: p.id, section: p.path, text: p.body })) };
  const asked = choice.candidates?.[0]?.content;
  if (asked && call) {
    contents.push(asked, { role: "user", parts: [{ functionResponse: { id: call.id, name: call.name, response: { ...result, ...(aboutUser && { about_the_user: aboutUser, use_it_to: "make the advice personal. Start with the skills their resume is missing for the jobs shown, and never tell them to learn something they already have. Cite chunks only for facts from chunks." }), how_to_reply: replyStyle[script] } } }] });
  }

  const gapNames = gaps.map((gap) => gap.replace(/ \(taught.*$/, ""));
  const personal = (text: string) => [
    ...(aboutUser && wantsToLearn && gapNames.length && !gapNames.some((gap) => mentions(text, gap)) ? [`start with the skills this user is missing for the jobs shown to them: ${gaps.join(", ")}`] : []),
    ...(aboutUser ? wrongReason(stripCitations(text), jobsSeen) : []),
  ];
  const write = async () => (await generate(trace, "write_reply", contents, { systemInstruction: systemPrompt, tools, toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.NONE } } })).text?.trim() ?? "";
  let reply = await write();
  onStage("checking");
  let check = checkReply(reply, evidence, message, question);
  const problems = [...check.facts, ...check.style, ...personal(reply)];
  let rewrites = 0;

  if (!reply || problems.length) {
    rewrites = 1;
    // A true fact can fail only because its passage was not among the first results, so look that sentence up before rewriting.
    const unproved = check.facts.length && !wantsPerson ? await lookUp(trace, reply, evidence) : [];
    passages = [...passages, ...unproved];
    evidence = [...evidence, ...unproved];
    const more = unproved.length ? ` More chunks: ${JSON.stringify(unproved.map((p) => ({ id: p.id, section: p.path, text: p.body })))}` : "";
    contents.push(
      { role: "model", parts: [{ text: reply || "(empty)" }] },
      { role: "user", parts: [{ text: `A checker found problems in that reply: ${problems.join("; ") || "it was empty"}. Write the whole reply again with these fixed. If the user gave a wrong number, do not repeat it: give the right one from the chunks. Do not mention the checker.${more}` }] },
    );
    reply = await write();
    check = checkReply(reply, evidence, message, question);
  }

  const checks = { searchedFor: wantsPerson ? undefined : question, verified: check.verified, rewrites, problems };
  if (!reply || check.facts.length) {
    // Still wrong after a rewrite: an honest "I don't know" is better than a wrong fee.
    return { content: dontKnow[script], outcome: "blocked", topic, sources: [], jobs: [], checks: { ...checks, verified: 0, problems: [...problems, ...check.facts] } };
  }

  const tag = reply.match(/\[(none|partial)\]/i)?.[1].toLowerCase();
  // A reply tagged [none] that still cites a chunk did answer something.
  const outcome: Outcome = wantsPerson ? "contact" : tag === "partial" || (tag === "none" && check.cited.length) ? "partial" : tag === "none" ? "not_in_kb" : check.cited.length ? "answered" : "small_talk";
  let content = stripCitations(reply);
  if ((outcome === "not_in_kb" || outcome === "partial" || outcome === "contact") && !content.includes(contact.email)) content += `\nWhatsApp: ${contact.whatsapp}\nEmail: ${contact.email}`;
  const sources = outcome === "not_in_kb" ? [] : passages.filter((p) => check.cited.includes(p.id));
  return { content, outcome, topic, sources, jobs: [], checks };
}
