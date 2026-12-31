/**
 * Measures the job search on the real portal: is every job shown really in the city, and really about the skill, that was asked for?
 * It has its own simple rules and does not use the app's, so a mistake in the app's rules cannot hide here. No Gemini. Run: npm run test:jobs
 */
import { findJobs, type JobCard } from "../src/lib/jobs/find.ts";
import { jobsForKeyword, jobsForProfile } from "../src/lib/jobs/portal.ts";
import type { Job } from "../src/lib/jobs/parse.ts";
import type { Profile } from "../src/lib/resume/profile.ts";

const cities: Record<string, RegExp> = {
  Bangalore: /bengaluru|bangalore/i,
  Hyderabad: /hyderabad|secunderabad/i,
  Pune: /pune/i,
  Chennai: /chennai|madras/i,
  Mumbai: /mumbai/i,
  Gurgaon: /gurugram|gurgaon/i,
};
const subjects: Record<string, RegExp> = {
  Python: /python/i,
  Java: /\bjava\b/i,
  React: /\breact/i,
  "AI engineer": /\b(ai|artificial intelligence)\b|\bai[/-]|genai/i,
  "Data scientist": /data (and applied )?scien/i,
  "Data engineer": /data engineer/i,
  "Generative AI": /generative ai|gen ?ai/i,
  "Backend developer": /back-?end/i,
};
const fresher: Profile = {
  headline: "AI/ML Engineer", years: 0, city: "Hyderabad", education: [],
  skills: ["Python", "SQL", "LangChain", "LangGraph", "FastAPI", "React", "JavaScript", "RAG", "LLMs", "Generative AI"],
} as unknown as Profile;

const about = (job: Job | JobCard, words: RegExp) => words.test(`${job.title} ${("matched" in job ? [...job.matched, ...job.missing] : job.skills).join(", ")}`);
const inside = (job: Job | JobCard, city: RegExp) => job.locations.some((place) => city.test(place));

const pool = new Map<string, Job>();
const total = { searches: 0, shown: 0, wrongPlace: 0, wrongSubject: 0, empty: 0, missed: 0 };
const problems = new Set<string>();
const results: { subject: string; city: string; who: string; cards: JobCard[] }[] = [];
// One subject at a time: the portal answers "busy" to more than about 20 searches at once.
for (const subject of Object.keys(subjects)) {
  for (const job of await jobsForKeyword(subject)) pool.set(job.id, job);
  for (const city of Object.keys(cities))
    for (const [who, profile] of [["no resume", null], ["fresher", fresher]] as const) results.push({ subject, city, who, cards: (await findJobs({ keyword: subject, city }, profile)).cards });
}
for (const job of await jobsForProfile("Role: AI Engineer. Skills: Python. Experience: 3", 40)) if (!pool.has(job.id)) pool.set(job.id, job);

for (const { subject, city, who, cards } of results) {
  total.searches++;
  total.shown += cards.length;
  for (const job of cards) {
    const place = `${job.title.slice(0, 50)} (${job.locations.join("; ")}${job.mode === "remote" ? "; remote" : ""})`;
    if (!inside(job, cities[city])) { total.wrongPlace++; problems.add(`${subject} in ${city}: wrong place: ${place}`); }
    if (!about(job, subjects[subject])) { total.wrongSubject++; problems.add(`${subject} in ${city}: nothing shows it is about ${subject}: ${place}`); }
  }
  if (cards.length) continue;
  total.empty++;
  // The walk-in of 12 December is over, so not showing it is right.
  const there = [...pool.values()].filter((job) => !/walk-in drive \(12 dec\)/i.test(job.title) && inside(job, cities[city]) && about(job, subjects[subject]));
  if (who === "no resume" && there.length) { total.missed++; problems.add(`${subject} in ${city}: said none, but the portal has ${there[0].title}`); }
}
const share = (bad: number) => `${total.shown - bad} of ${total.shown} (${Math.round((100 * (total.shown - bad)) / Math.max(1, total.shown))}%)`;
if (process.argv.includes("--list")) for (const problem of problems) console.log("-", problem);
console.log(`${total.searches} searches, ${total.shown} jobs shown, ${total.empty} searches with none`);
console.log(`Right city: ${share(total.wrongPlace)}\nRight skill or role: ${share(total.wrongSubject)}\nSaid none although the portal had one: ${total.missed}`);
process.exit(0);
