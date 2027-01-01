import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { plainAdvice, tidy, wrongAdvice, wrongLesson, wrongMatch, wrongPay, wrongPraise, wrongReason, wrongRequest } from "../src/lib/agent/jobs-reply.ts";
import type { JobCard } from "../src/lib/jobs/find.ts";
import { findLessons, graduateAt, parseGraduates } from "../src/lib/jobs/alumnx.ts";
import { parseJobs, type Job } from "../src/lib/jobs/parse.ts";
import { citiesIn, citiesNamed } from "../src/lib/jobs/places.ts";
import { elsewhere, isAbout, isOver, rankJobs, titleMatch } from "../src/lib/jobs/rank.ts";
import { expandSkills, mentions, skillKey } from "../src/lib/jobs/skills.ts";
import { splitKnowledgeBase } from "../src/lib/kb/split.ts";
import { graduatesIn, type Profile } from "../src/lib/resume/profile.ts";
import { anonymise, findName, readResume } from "../src/lib/resume/read.ts";

const portal = JSON.parse(readFileSync("tests/fixtures/portal-results.json", "utf8")) as Record<"fresher" | "senior" | "nontech", string>;
const kb = splitKnowledgeBase(readFileSync("data/knowledge-base.md", "utf8"));
const job = (over: Partial<Job>): Job => ({ id: "x", url: "https://alumnx.com/jobs/x", title: "Engineer", company: "A", mode: null, locations: ["Hyderabad, India"], experience: "0-3 yrs", minYears: 0, maxYears: 3, skills: ["Python", "SQL"], portalRank: 1, ...over });

test("reads the portal's results", () => {
  const jobs = parseJobs(portal.fresher, true);
  assert.equal(jobs.length, 10);
  assert.deepEqual(jobs[0], { id: "7896e8d9", url: "https://alumnx.com/jobs/7896e8d9", title: "AI Automation Engineer", company: "DataBeat", mode: null, locations: ["Hyderabad, India", "India"], experience: "0-3 yrs", minYears: 0, maxYears: 3, skills: ["Python", "SQL", "LangChain", "FastAPI", "LangGraph"], portalRank: 1 });
});

test("drops a listing whose link is not a portal page", () => {
  assert.equal(parseJobs("1. **Easy money** at X\n   Experience: Fresher | Location: India | Skills: Python\n   Apply: https://alumnx.com.evil.io/jobs/1", true).length, 0);
});

test("treats spellings of one skill as the same", () => {
  assert.equal(skillKey("React.js"), skillKey("ReactJS"));
  assert.equal(skillKey("LLMS"), "llm");
  assert.ok(expandSkills(["Spring Boot"]).has("java"));
  assert.ok(!expandSkills(["Java"]).has("javascript"));
  assert.ok(mentions("Built with Node.js and REST API", "NodeJS"));
  assert.ok(!mentions("JavaScript only", "Java"));
});

test("puts the best Hyderabad job first for a fresher and leaves out the product job", () => {
  const { jobs } = rankJobs(parseJobs(portal.fresher, true), { skills: ["Python", "SQL", "LangChain", "FastAPI", "RAG"], years: 0, city: "Hyderabad" }, { top: 10 });
  assert.equal(jobs[0].company, "DataBeat");
  assert.deepEqual(jobs[0].missing, ["LangGraph"]);
  assert.ok(!jobs.some((j) => /Product Manager/.test(j.title)));
});

test("moves the Java job above the big data job for a Java developer", () => {
  const { jobs } = rankJobs(parseJobs(portal.senior, true), { skills: ["Java", "Spring Boot", "MySQL", "Kafka", "AWS"], years: 6, city: "Bangalore" });
  assert.match(jobs[0].title, /Java/);
  assert.equal(jobs[0].portalRank, 2);
});

test("says nothing fits a pastry chef", () => {
  assert.equal(rankJobs(parseJobs(portal.nontech, true), { skills: ["Baking", "Menu planning", "Cake decoration"], years: 4, city: "Hyderabad" }).jobs.length, 0);
});

test("does not trust a 'Fresher' label on a senior title", () => {
  const wants = { skills: ["Python", "SQL"], years: 0, city: null };
  assert.equal(rankJobs([job({ title: "Head of Technology", maxYears: 1 })], wants).jobs.length, 0);
  assert.equal(rankJobs([job({ title: "Trainee - AI", maxYears: 1 })], wants).jobs.length, 1);
});

test("a city the user asks for is a strict filter", () => {
  const wants = { skills: ["Python", "SQL"], years: 1, city: "Hyderabad" };
  const listings = [
    job({ id: "remote", mode: "remote", locations: ["Hyderabad, India"] }), // the mistake a user found: shown for Bangalore because it is remote
    job({ id: "india", locations: ["India"] }),
    job({ id: "pune", locations: ["Pune, India"] }),
    job({ id: "old-name", locations: ["Hyderabad, India", "Bangalore, India"] }),
    job({ id: "new-name", locations: ["Greater Bengaluru Area, India"] }),
  ];
  const ids = (cities: string[], more = {}) => rankJobs(listings, { ...wants, ...more }, { cities }).jobs.map((j) => j.id).sort();
  assert.deepEqual(ids(["Bengaluru"]), ["new-name", "old-name"]);
  assert.deepEqual(ids(["Pune"]), ["pune"]);
  assert.deepEqual(ids(["Chennai"]), []);
  assert.deepEqual(ids(["Bengaluru"], { remoteOnly: true }), ["remote"]);
  assert.deepEqual(rankJobs(listings, wants, { cities: ["Bengaluru"] }).jobs.find((j) => j.id === "old-name")?.locations, ["Bengaluru, India", "Hyderabad, India"]);
  assert.deepEqual(elsewhere(listings, wants).find((e) => e.place === "Pune"), { place: "Pune", jobs: 1 });
});

test("reads cities in every spelling and three scripts", () => {
  assert.deepEqual(citiesIn("Bangalore, India"), ["Bengaluru"]);
  assert.deepEqual(citiesIn("Pune or Mumbai"), ["Pune", "Mumbai"]);
  assert.deepEqual(citiesIn("India"), []);
  assert.ok(citiesIn("Delhi NCR").includes("Gurugram"));
  assert.deepEqual(citiesNamed("show me python jobs in banglore"), ["Bengaluru"]);
  assert.deepEqual(citiesNamed("హైదరాబాద్‌లో ఉద్యోగాలు"), ["Hyderabad"]);
  assert.deepEqual(citiesNamed("बेंगलुरु में नौकरी"), ["Bengaluru"]);
  assert.deepEqual(citiesNamed("jobs outside Hyderabad"), []);
  assert.deepEqual(citiesNamed("Which jobs fit me?"), []);
});

test("a walk-in whose date has passed is not shown", () => {
  const wipro = "Wipro Walk-in Drive (12 Dec) – Python";
  assert.equal(isOver(wipro, new Date("2026-12-31")), true);
  assert.equal(isOver(wipro, new Date("2027-01-03")), true);
  assert.equal(isOver(wipro, new Date("2026-12-12T10:00:00")), false);
  assert.equal(isOver("Walk-in Drive (9 Jan)", new Date("2026-12-31")), false);
  assert.equal(isOver("Python Developer", new Date("2026-12-31")), false);
});

test("a job must show that it is about what was asked", () => {
  const about = (title: string, skills: string[], keyword: string) => isAbout({ title, skills }, keyword);
  assert.ok(about("Trainee", ["Python"], "Python"));
  assert.ok(!about("AI Architect", [], "Python"));
  assert.ok(!about("Web Developer", ["JavaScript"], "Java"));
  assert.ok(about("SDE II – Backend Engineering", [], "Backend developer"));
  assert.ok(about("GenAI / Agentic AI Engineer", [], "Generative AI engineer"));
  assert.ok(about("ML Engineer", [], "Machine learning engineer"));
  assert.ok(about("Walk-in – Data Science", [], "Data scientist"));
  assert.ok(!about("Software Engineer", ["Data Quality"], "Data engineer"));
  assert.ok(!about("Data Analyst", ["SQL"], "Data engineer"));
});

test("links missing skills to the right week and companies to graduates", () => {
  const weeks = kb.filter((c) => /^Week: Week/.test(c.body));
  const week = (skill: string) => findLessons(weeks, [skill])[0]?.week;
  assert.deepEqual([week("LangGraph"), week("Rag"), week("MCP"), week("Vector Databases"), week("Kubernetes"), week("AI/ML")], [2, 4, 6, 4, undefined, undefined]);
  const graduates = parseGraduates(kb.filter((c) => /Success stories/.test(c.path)));
  assert.equal(graduates.length, 8);
  assert.deepEqual(graduateAt(graduates, "DataBeat")?.name, "Deepanshu Sonwane");
  assert.equal(graduateAt(graduates, "GlobalData")?.name, "Ramu Nukavarapu");
  assert.equal(graduateAt(graduates, "Data"), null);
});

const RESUME = `ASHA RAO TESTER
AI Engineer | Hyderabad | +91 98765 43210 | asha.tester@example.com
linkedin.com/in/asha-tester  https://github.com/ashatester
Date of Birth: 01/02/2003
Address: Plot 5, Madhapur, Hyderabad 500081
B.Tech 2021 - 2025, 8.4 CGPA
Projects: Asha's RAG chatbot using Python, FastAPI and LangChain`;

test("removes everything that identifies the person before Gemini sees it", () => {
  assert.equal(findName(RESUME), "ASHA RAO TESTER");
  const clean = anonymise(RESUME);
  for (const secret of [/asha/i, /tester/i, /98765/, /example\.com/, /linkedin\.com/, /github\.com/, /01\/02\/2003/, /500081/]) assert.doesNotMatch(clean, secret);
  for (const kept of ["Location: Hyderabad", "2021 - 2025", "RAG chatbot using Python, FastAPI and LangChain", "AI Engineer"]) assert.ok(clean.includes(kept), kept);
});

test("refuses files that are not a readable resume", async () => {
  const read = (s: string) => readResume(new Uint8Array(Buffer.from(s, "latin1")));
  await assert.rejects(read("\xD0\xCF\x11\xE0 old word"), /\.docx/);
  await assert.rejects(read("MZ an exe renamed to .pdf"), /PDF or Word/);
  await assert.rejects(read("%PDF-1.4 broken"), /damaged/);
  await assert.rejects(readResume(new Uint8Array(4 * 1024 * 1024 + 1)), /4 MB/);
});

test("stops a claim that the Accelerator teaches something it doesn't", () => {
  const card = (lessons: JobCard["lessons"]) => ({ missing: ["Distributed Systems", "LangGraph"], lessons }) as unknown as JobCard;
  const langgraph = card([{ skill: "LangGraph", week: 2, theme: "Building AI Agents", chunkId: "c15" }]);
  assert.ok(wrongLesson("Learn distributed systems first, a key topic covered during our accelerator week.", [card([])]).length);
  assert.ok(wrongLesson("Learn distributed systems, taught in Week 2 of the AI FDE Accelerator.", [langgraph]).length);
  assert.deepEqual(wrongLesson("Learn LangGraph first. LangGraph is taught in Week 2 of the AI FDE Accelerator.", [langgraph]), []);
  assert.deepEqual(wrongLesson("This job lists distributed systems.", [card([])]), []);
});

test("removes portfolio sites and usernames that contain the name", () => {
  const clean = anonymise(`K. ASHWATHI RAO
AI Engineer | Hyderabad | ashwathirao.vercel.app | ashwathi.dev
Live Demo: my-campus-ashwathiraos-projects.vercel.app | Code: github.com/ashwathirao/campus
Best project (github.com/ashwathirao/Engine-Check). LeetCode user: ashwathirao99
Skills: Next.js, Three.js, Node.js, ASP.NET, Socket.io, B.Tech, scikit-learn`);
  assert.doesNotMatch(clean, /ashwathi/i);
  assert.doesNotMatch(clean, /vercel\.app|github\.com/);
  assert.ok(clean.includes("Best project ([link removed])."));
  assert.ok(clean.includes("Skills: Next.js, Three.js, Node.js, ASP.NET, Socket.io, B.Tech, scikit-learn"));
});

test("understands skills written with hyphens or brackets", () => {
  const has = expandSkills(["Retrieval-Augmented Generation (RAG)", "Vector Databases (ChromaDB)", "AWS (S3, Bedrock)", "XGBoost"]);
  for (const skill of ["rag", "generative ai", "vector databases", "chromadb", "aws", "bedrock", "machine learning"]) assert.ok(has.has(skill), skill);
  assert.equal(skillKey("scikit-learn"), skillKey("Scikit Learn"));
});

test("never tells someone to learn a skill they already have, or hides that a job is unpaid", () => {
  const card = (over: Partial<JobCard>) => ({ title: "AI Engineer", personal: true, matched: ["Python", "REST APIs"], missing: [], lessons: [], ...over }) as unknown as JobCard;
  assert.ok(wrongAdvice("If you want that role, you should prioritize learning REST APIs first.", [card({})]).length);
  assert.deepEqual(wrongAdvice("It focuses on the Python skills you already have.", [card({})]), []);
  assert.deepEqual(wrongAdvice("Learn MCP next, it goes well with Python.", [card({ missing: ["MCP"] })]), []);
  assert.deepEqual(wrongAdvice("Your machine learning and Python skills fit well.", [card({ matched: ["Machine Learning", "Python"] })]), []);
  const unpaid = card({ title: "AI Intern (Unpaid, Equity Pool)" });
  assert.ok(wrongPay("This remote role is a perfect match.", [unpaid]).length);
  assert.deepEqual(wrongPay("It fits well, but it is unpaid.", [unpaid]), []);
  assert.ok(wrongPay("Please note that this position is unpaid.", [card({})]).length);
});

test("internships only means internships only", () => {
  const { jobs, leftOut } = rankJobs([job({ id: "a", title: "Associate Engineer" }), job({ id: "b", title: "AI Intern" }), job({ id: "c", title: "Internal Tools Engineer" })], { skills: ["Python", "SQL"], years: 0, city: null, internshipsOnly: true });
  assert.deepEqual(jobs.map((j) => j.id), ["b"]);
  assert.equal(leftOut["not an internship"], 2);
});

test("only says the user has every skill when the card agrees", () => {
  const card = (title: string, company: string, missing: string[]) => ({ title, company, personal: true, matched: ["Java"], missing, lessons: [] }) as unknown as JobCard;
  const java = card("Backend Engineer", "ENTER (hiring for a client)", ["Distributed Systems"]);
  const full = card("AI Automation Engineer", "DataBeat", []);
  assert.ok(wrongMatch("The Backend Engineer role at ENTER is a great match. You already have every skill it lists.", [java]).length);
  assert.ok(wrongMatch("The DataBeat role fits. ENTER is good too. You have all the required skills for it.", [full, java]).length);
  assert.deepEqual(wrongMatch("You already have every skill it lists except for Distributed Systems.", [java]), []);
  assert.deepEqual(wrongMatch("The role at DataBeat is a great match since you have every skill it lists.", [full, java]), []);
});

test("knows when a student graduates, and says nothing to graduates or experienced people", () => {
  const today = new Date("2027-01-03");
  const studied = (years: number, ...dates: string[]) => graduatesIn({ years, education: dates.map((year) => ({ qualification: "B.Tech", institution: "X", year })) } as Profile, today);
  assert.equal(studied(0, "2023 – 2027", "2021 – 2023"), 2027);
  assert.equal(studied(0, "2024-28"), 2028);
  assert.equal(studied(0, "Expected May 2027"), 2027);
  assert.equal(studied(0, "2022 - 2026"), null);
  assert.equal(studied(0, "", "Present"), null);
  assert.equal(studied(4, "2025 - 2027"), null);
  assert.equal(graduatesIn({ years: 0, education: [{ qualification: "B.Tech", institution: "X", year: "2027" }] } as unknown as Profile, new Date("2027-08-01")), null);
});

test("a listing that names no skills is counted, not shown", () => {
  const anyone = { skills: [], years: null, city: null };
  const { jobs, leftOut } = rankJobs([job({ id: "vague", title: "AI Architect", skills: [] }), job({ id: "real", title: "Associate Engineer", skills: ["Python", "pytest", "LangGraph", "MCP"] })], anyone, { keyword: "Python" });
  assert.deepEqual(jobs.map((j) => j.id), ["real"]);
  assert.equal(leftOut["skills not listed"], 1);
});

test("looks for whole words in a title", () => {
  assert.equal(titleMatch("Trainee Accountant", "AI"), 0);
  assert.equal(titleMatch("AI/ML Intern", "AI internships"), 1);
  assert.equal(titleMatch("Data and Applied Scientist", "data scientist jobs"), 1);
  assert.equal(titleMatch("Product Manager Intern", "AI intern"), 0);
});

test("does not ask for a resume it already has, or praise a weak match", () => {
  const job = (score: number) => ({ title: "AI Engineer", company: "Acme", personal: true, score, matched: ["SQL"], missing: ["Python"], lessons: [] }) as unknown as JobCard;
  assert.ok(wrongRequest("Please attach your resume so I can give a personal match.", true).length);
  assert.deepEqual(wrongRequest("Please attach your resume so I can give a personal match.", false), []);
  assert.deepEqual(wrongRequest("Python is not in your resume.", true), []);
  assert.ok(wrongPraise("The AI Engineer role is a great option to consider.", [job(48)]).length);
  assert.deepEqual(wrongPraise("The AI Engineer role is a partial match.", [job(48)]), []);
  assert.deepEqual(wrongPraise("The AI Engineer role is a great option to consider.", [job(85)]), []);
  assert.ok(wrongMatch("You have every skill AI Engineer lists for SQL, but you should start by learning Python.", [job(48)]).length);
  assert.deepEqual(wrongMatch("You have every skill it lists but Python.", [job(48)]), []);
});

/** The jobs and the words of real replies, so the mistakes people saw cannot come back. */
const lesson = (skill: string, week: number) => ({ skill, week, theme: "", chunkId: "c1" });
const shown = (title: string, company: string, score: number, matched: string[], missing: string[], lessons: JobCard["lessons"] = []) => ({ title, company, score, matched, missing, lessons, personal: true }) as unknown as JobCard;
const iqvia = shown("AI/ML Intern", "IQVIA", 79, ["Python", "Machine Learning"], ["Statistics"]);
const bajaj = shown("Data Scientist", "Bajaj General Insurance", 69, ["Machine Learning", "SQL"], ["Mathematical Modelling", "AI"], [lesson("AI", 1)]);
const databeat = shown("AI Automation Engineer", "DataBeat", 65, ["Python", "SQL"], ["LangChain", "FastAPI", "LangGraph"], [lesson("LangChain", 2), lesson("LangGraph", 2)]);
const cornerstone = shown("Associate AI Engineer", "Cornerstone", 75, ["Java", "Node.js"], ["GO", "Generative AI"], [lesson("Generative AI", 1)]);

test("never gives a skill the course doesn't teach as the reason to join it", () => {
  const bad = (reply: string, ...cards: JobCard[]) => assert.ok(wrongReason(reply, cards).length, reply);
  const good = (reply: string, ...cards: JobCard[]) => assert.deepEqual(wrongReason(reply, cards), [], reply);
  bad("For the Bajaj General Insurance role, you should focus on learning AI through our AI FDE Accelerator, as you are missing Mathematical Modelling.", iqvia, bajaj);
  bad("You are missing Mathematical Modeling, so join the Accelerator to learn AI.", bajaj);
  bad("The DataBeat position is a good match, though you should first learn LangChain through the AI FDE Accelerator to cover the skills it lists.", iqvia, databeat);
  bad("Our Accelerator teaches LangChain and closes all the gaps.", databeat);
  bad("Learn LangGraph and FastAPI in Week 2 of the Accelerator.", databeat);

  good("For the Bajaj General Insurance role, learn AI first, which is taught in Week 1 of the AI FDE Accelerator. Mathematical Modelling is also missing, so learn that separately.", iqvia, bajaj);
  good("For the Cornerstone role, you should focus on learning Generative AI, which is covered in Week 1 of the AI FDE Accelerator, while GO remains a skill to pick up separately.", iqvia, cornerstone);
  good("To go further, learn Generative AI in Week 1 of the AI FDE Accelerator.", cornerstone);
  good("Learn LangChain, one of the skills it lists, in Week 2 of the Accelerator.", databeat);
  good("For the Data Scientist role, learn AI in Week 1 of the Accelerator.", shown("Data Scientist", "X", 70, [], ["AI", "Data Scientist"], [lesson("AI", 1)]));
  good("AI Automation Engineer కోసం FastAPI ని విడిగా నేర్చుకోండి మరియు Week 2 of the AI FDE Accelerator లో LangChain, LangGraph నేర్చుకోవచ్చు.", databeat);
  good("LangChain के लिए Week 2 of the AI FDE Accelerator देखें और FastAPI अलग से सीखें।", databeat);
  bad("FastAPI, LangChain నేర్చుకోవడానికి Week 2 of the AI FDE Accelerator చూడండి.", databeat);
  bad("FastAPI और LangChain के लिए Week 2 of the AI FDE Accelerator देखें।", databeat);
  good("The Accelerator covers all the skills it lists, starting with LangChain in Week 2.", shown("AI Engineer", "X", 70, [], ["LangChain", "LangGraph"], [lesson("LangChain", 2), lesson("LangGraph", 2)]));
});

test("the line written by code is personal and passes every check", () => {
  assert.equal(plainAdvice([bajaj, iqvia], "latin"), "The job that fits you best right now is Data Scientist, Bajaj General Insurance. Skills you already have: Machine Learning, SQL. Missing from your resume: Mathematical Modelling, AI. Week 1 of the AI FDE Accelerator teaches AI. Learn separately: Mathematical Modelling.");
  assert.match(plainAdvice([shown("Analyst", "X", 50, [], ["SAP"])], "latin"), /only a partial match/);
  assert.equal(plainAdvice([{ ...bajaj, personal: false }], "latin"), "These are the jobs that fit best right now.");
  for (const script of ["latin", "telugu", "devanagari"] as const) for (const card of [iqvia, bajaj, databeat, cornerstone]) {
    const line = plainAdvice([card], script);
    assert.deepEqual([wrongReason, wrongLesson, wrongAdvice, wrongMatch, wrongPraise, wrongPay].flatMap((check) => check(line, [card])), [], line);
  }
});

test("never asks for a resume that is already here, in any language", () => {
  for (const reply of ["कृपया अपना resume साझा करें ताकि मैं बेहतर मिलान ढूंढ सकूं।", "దయచేసి మీ resume పంపండి.", "Please attach your resume."]) {
    assert.ok(wrongRequest(reply, true).length, reply);
    assert.deepEqual(wrongRequest(reply, false), []);
  }
  assert.deepEqual(wrongRequest("resume साझा करने के लिए धन्यवाद।", true), []);
});

test("drops a list that repeats the cards, and a wrong Telugu word", () => {
  assert.equal(tidy("Both fit you.\n\n1. Data Scientist at Bajaj General Insurance\n2. AI/ML Intern at IQVIA", [bajaj, iqvia]), "Both fit you.");
  assert.equal(tidy("Data Scientist at Bajaj General Insurance is a good match.\n\nLearn SQL.", [bajaj]), "Data Scientist at Bajaj General Insurance is a good match.\n\nLearn SQL.");
  assert.equal(tidy("ఈ ఉద్యమం మీకు సరిపోతుంది.", []), "ఈ ఉద్యోగం మీకు సరిపోతుంది.");
});

test("the name of the course does not count as teaching AI", () => {
  assert.ok(wrongLesson("Mathematical Modelling is covered in the AI FDE Accelerator.", [bajaj]).length);
  assert.deepEqual(wrongLesson("Learn AI in Week 1 of the AI FDE Accelerator.", [bajaj]), []);
});

test("calls a job great only when most of its skills match", () => {
  const both = [iqvia, bajaj];
  assert.ok(wrongPraise("The AI/ML Intern role at IQVIA and the Data Scientist role at Bajaj General Insurance are great options for you.", both).length);
  assert.deepEqual(wrongPraise("The AI/ML Intern role at IQVIA is a great match, and the Data Scientist role at Bajaj General Insurance is a good option.", both), []);
  assert.deepEqual(wrongPraise("The DataBeat position is a good match.", [databeat]), []);
  assert.deepEqual(wrongPraise("The DataBeat position is not a great match.", [databeat]), []);
  assert.ok(wrongPraise("IQVIA fits well. Acme is a great option too.", [iqvia, shown("AI Engineer", "Acme", 48, [], ["Python"])]).length);
  // Without a resume there is no match to praise or doubt.
  assert.deepEqual(wrongPraise("These are great options.", [{ ...bajaj, personal: false }]), []);
});
