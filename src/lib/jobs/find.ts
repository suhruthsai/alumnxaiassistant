import type { Passage } from "../kb/search.ts";
import type { Profile } from "../resume/profile.ts";
import { graduatesIn, profileSummary } from "../resume/profile.ts";
import { alumnxLinks, type Graduate, type Lesson } from "./alumnx.ts";
import { mergeJobs, type Job } from "./parse.ts";
import { jobsForKeyword, jobsForProfile } from "./portal.ts";
import { citiesIn } from "./places.ts";
import { elsewhere, isAbout, isInternship, isUnpaid, namesNothing, rankJobs, type RankedJob } from "./rank.ts";

export type JobCard = Omit<RankedJob, "minYears" | "maxYears"> & { lessons: Lesson[]; graduate: Graduate | null; /** Compared with a resume. Without one, a score or a "missing skill" would mean nothing. */ personal: boolean; /** Set on full-time jobs when the user is still studying. */ graduatesIn?: number | null };
export type JobSearch = { cards: JobCard[]; checked: number; leftOut: Record<string, number>; /** The cities asked for. */ cities: string[]; /** Only when nothing was found in them. */ elsewhere: { place: string; jobs: number }[] };
export type JobWish = { keyword?: string; role?: string; city?: string; years?: number; remoteOnly?: boolean; internshipsOnly?: boolean };

/** Every spelling the portal's listings use for a city, because its search compares letters. */
const byCity = async (cities: string[]) => {
  const names = cities.slice(0, 3).flatMap((city) => ({ Bengaluru: ["Bengaluru", "Bangalore"], Gurugram: ["Gurugram", "Gurgaon"] })[city] ?? [city]);
  return Promise.all(names.map((name) => jobsForKeyword(name).catch(() => [])));
};

/** The resume search returns few jobs per city, never says whether one is remote and shows few internships, so those wishes add a keyword search. */
async function searchForProfile(summary: string, wish: JobWish, cities: string[]): Promise<Job[]> {
  const lists = [await jobsForProfile(summary, 40)];
  // If an extra search fails, the main one still stands.
  if (cities.length) lists.push(...(await byCity(cities)));
  if (wish.remoteOnly) lists.push(await jobsForKeyword("remote").catch(() => []));
  if (wish.internshipsOnly) lists.push(await jobsForKeyword("intern").catch(() => []));
  return mergeJobs(...lists);
}

/** "AI" alone brings few internships, so the internship list is searched too. The ranking keeps only the ones about the keyword. */
async function searchForKeyword(keyword: string, wish: JobWish, cities: string[]): Promise<Job[]> {
  if (namesNothing(keyword) && cities.length) return mergeJobs(...(await byCity(cities)));
  const found = await jobsForKeyword(keyword);
  if (!wish.internshipsOnly) return found;
  const interns = await jobsForKeyword("intern").catch(() => []);
  return mergeJobs(found, interns.filter((job) => isAbout(job, keyword)));
}

export async function findJobs(wish: JobWish, profile: Profile | null): Promise<JobSearch> {
  const cities = citiesIn(wish.city);
  // A role they name is what they want to see, whether or not there is a resume.
  const keyword = wish.keyword ?? wish.role;
  const summary = profile && profileSummary({ ...profile, headline: wish.role || profile.headline, city: cities[0] ?? profile.city });
  const found = keyword ? await searchForKeyword(keyword, wish, cities) : await searchForProfile(summary!, wish, cities);
  const wants = { skills: profile?.skills ?? [], years: wish.years ?? profile?.years ?? null, city: profile?.city || null, remoteOnly: wish.remoteOnly, internshipsOnly: wish.internshipsOnly };
  const ranking = rankJobs(found, wants, { cities, keyword });
  const none = !ranking.jobs.length && cities.length > 0;
  const links = await alumnxLinks(ranking.jobs);
  const year = profile && graduatesIn(profile);
  return {
    checked: ranking.checked,
    leftOut: ranking.leftOut,
    cities,
    elsewhere: none ? elsewhere(found, wants, keyword) : [],
    cards: ranking.jobs.map(({ minYears: _min, maxYears: _max, ...job }, i) => ({ ...job, ...links[i], ...(!profile && { lessons: [] }), personal: !!profile, graduatesIn: isInternship(job) ? null : year })),
  };
}

/** A job as plain text: what the model reads, what the fact check compares with, and what the chat remembers. */
export function describeJob(job: JobCard): string {
  return [
    `${job.rank}. ${job.title}${job.company ? ` at ${job.company}` : ""}`,
    `Location: ${job.locations.join("; ") || "not stated"}`,
    `Experience: ${job.experience}`,
    job.mode === "remote" && "Work mode: remote",
    isUnpaid(job) && "This job is UNPAID: it pays no salary",
    job.matched.length && `Skills the user has: ${job.matched.join(", ")}`,
    !job.personal && job.missing.length && `Skills the job lists: ${job.missing.join(", ")}`,
    job.personal && job.missing.length && `Skills the job lists that are not in the resume: ${job.missing.join(", ")}`,
    job.personal && job.missing.length > job.lessons.length &&
      `To learn separately, because no Accelerator week teaches it: ${job.missing.filter((s) => !job.lessons.some((l) => l.skill === s)).join(", ")}`,
    job.personal && job.matched.length && !job.missing.length && "The user already has every skill this job lists, so there is nothing to learn for it",
    ...job.lessons.map((l) => `${l.skill} is taught in Week ${l.week} (${l.theme}) of the AI FDE Accelerator`),
    job.graduatesIn && `This is a full-time job and the user graduates in ${job.graduatesIn}, so they should check the joining date before applying`,
    job.graduate && `Alumnx success story: ${job.graduate.name}, ${job.graduate.role} at ${job.graduate.company}`,
  ].filter(Boolean).join(". ");
}
export const jobEvidence = (cards: JobCard[]): Passage[] => cards.map((job) => ({ id: `j${job.rank}`, path: job.title, body: describeJob(job) }));
