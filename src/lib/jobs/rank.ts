import type { Job } from "./parse.ts";
import { cityName, inCity, inIndia, tidyPlaces } from "./places.ts";
import { expandSkills, mentions, skillKey, skillOptions } from "./skills.ts";

/**
 * Our own ranking, in plain code: the same resume always gets the same order, and every point can be explained.
 *   skills 60  +  experience 25  +  location 15
 * A job that fails a hard rule is left out, however good the rest is. It is better to say "nothing fits".
 */
export type Wants = { skills: string[]; years: number | null; city: string | null; remoteOnly?: boolean; internshipsOnly?: boolean };
export type RankedJob = Job & {
  rank: number;
  score: number;
  matched: string[];
  missing: string[];
  points: { skills: number; experience: number; location: number };
};
export type Ranking = { jobs: RankedJob[]; fitting: RankedJob[]; checked: number; leftOut: Record<string, number> };

const isRemote = (job: Job) => job.mode === "remote" || job.locations.some((l) => /remote/i.test(l)) || /\bremote\b/i.test(job.title);

const SENIOR = /\b(senior|sr|lead|head|principal|staff|architect|director|manager|owner|chief|vp|founding)\b/i;
export const isInternship = (job: { title: string }) => /\b(intern|interns|internship|co-op)\b/i.test(job.title);
export const isUnpaid = (job: { title: string }) => /\bunpaid\b/i.test(job.title);

/** "Walk-in Drive (12 Dec)" stays on the portal after 12 December. The title gives no year, so the nearest such date counts. */
export function isOver(title: string, today = new Date()): boolean {
  const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
  const found = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i.exec(title);
  if (!found || !/\b(walk.?in|drive|hackathon|event)\b/i.test(title)) return false;
  const endOfDay = (year: number) => new Date(year, months.indexOf(found[2].toLowerCase()), Number(found[1]) + 1).getTime();
  const daysAway = (year: number) => (endOfDay(year) - today.getTime()) / 86_400_000;
  const year = today.getFullYear();
  return [year - 1, year, year + 1].map(daysAway).sort((a, b) => Math.abs(a) - Math.abs(b))[0] < 0;
}
const JUNIOR = /\b(intern|internship|trainee|co-op|fresher|graduate|associate|junior)\b/i;

/** Some listings say "Fresher" for a Head of Technology. The title is the better guide. */
function tooSenior(job: Job, years: number): boolean {
  return years <= 2 && SENIOR.test(job.title) && !JUNIOR.test(job.title);
}

function experiencePoints(job: Job, years: number | null): number | null {
  if (years === null) return 18;
  if (tooSenior(job, years)) return null;
  if (years < job.minYears) return job.minYears - years <= 1 ? 14 : null;
  if (job.maxYears === null || years <= job.maxYears) return 25;
  const over = years - job.maxYears;
  if (JUNIOR.test(job.title) && years >= 3) return null;
  return over <= 1 ? 18 : over <= 3 ? 8 : null;
}

/** A city the user asks for is a filter, not a wish. Without one, the city in the resume only gives extra points. */
function locationPoints(job: Job, asked: string[], home: string | null, remoteOnly: boolean): number | null {
  if (remoteOnly) return isRemote(job) && inIndia(job.locations) ? 15 : null;
  if (asked.length) return inCity(job.locations, asked) ? 15 : null;
  if (isRemote(job) && inIndia(job.locations)) return 15;
  if (home && inCity(job.locations, [cityName(home)])) return 15;
  if (!inIndia(job.locations)) return null; // work visas are a different question
  return home ? (job.locations.some((l) => l.toLowerCase() === "india") ? 9 : 4) : 10;
}

/** The words that say what the job is about: "AI internships in Pune" is about "ai". */
const topicWords = (keyword: string) => keyword.toLowerCase().replace(/\b(jobs?|roles?|openings?|positions?|freshers?|intern(?:ship)?s?|remote|senior|junior|in|for|the|any|all)\b/g, " ").split(/[\s,]+/).filter(Boolean);
export const namesNothing = (keyword: string) => !topicWords(keyword).length;

/** Different words for one kind of work: a "Backend developer" is a "Backend Engineer". */
const KINDS = [/^(engineers?|engineering|developers?|development|programmers?|sde|swe)$/, /^(scientists?|science)$/, /^(analysts?|analytics|analysis)$/];
const kindOf = (word: string) => KINDS.find((kind) => kind.test(word));
const hasKind = (title: string, kind: RegExp) => title.toLowerCase().split(/[^a-z]+/).some((word) => kind.test(word));
const split = (keyword: string) => {
  const words = topicWords(keyword);
  return { kinds: words.flatMap((word) => kindOf(word) ?? []), core: words.filter((word) => !kindOf(word)) };
};

/** How much of the keyword is in the title, from 0 to 1. Whole words only: "AI" is not in "Trainee". */
export function titleMatch(title: string, keyword: string): number {
  const text = title.replace(/\bgenai\b/gi, "Gen AI");
  const { kinds, core } = split(keyword);
  if (!kinds.length && !core.length) return 1;
  const cores = core.length && mentions(text, core.join(" ")) ? core.length : core.filter((word) => mentions(text, word)).length;
  return (cores + kinds.filter((kind) => hasKind(text, kind)).length) / (core.length + kinds.length);
}
export const listsSkill = (skills: string[], keyword: string) => skills.some((skill) => mentions(skill, topicWords(keyword).join(" ") || keyword));

/** Does the listing itself show that the job is about this? In the title, or in its skills. "Data engineer" is not proved by the skill "Data Quality". */
export function isAbout(job: { title: string; skills: string[] }, keyword: string): boolean {
  if (titleMatch(job.title, keyword) === 1) return true;
  const { kinds, core } = split(keyword);
  if (!kinds.length) return listsSkill(job.skills, keyword);
  const skill = skillKey(core.join(" "));
  return !!skill && kinds.every((kind) => hasKind(job.title, kind)) && job.skills.some((s) => skillOptions(s).includes(skill));
}

/**
 * Filters first, ranking second. A job in the wrong city, about something else or at the wrong level is left out before it gets any points.
 * Some listings name no skills at all. Nobody can check those, so they are counted for the user but not shown.
 */
export function rankJobs(jobs: Job[], wants: Wants, options: { cities?: string[]; top?: number; keyword?: string } = {}): Ranking {
  const has = expandSkills(wants.skills);
  const asked = options.cities ?? [];
  const leftOut: Record<string, number> = {};
  const drop = (why: string) => {
    leftOut[why] = (leftOut[why] ?? 0) + 1;
    return [];
  };

  const fitting = jobs.flatMap((job): RankedJob[] => {
    if (isOver(job.title)) return drop("already over");
    const location = locationPoints(job, asked, wants.city, !!wants.remoteOnly);
    if (location === null) return drop("wrong location");
    if (wants.internshipsOnly && !isInternship(job)) return drop("not an internship");
    if (options.keyword && !isAbout(job, options.keyword)) return drop(job.skills.length || split(options.keyword).kinds.length ? "about something else" : "skills not listed");
    const matched = job.skills.filter((s) => skillOptions(s).some((option) => has.has(option)));
    const missing = job.skills.filter((s) => !matched.includes(s));
    // One shared word such as "SQL" is not a match. Half the list, or two skills, is.
    // Someone who names a role has already chosen, so there the title decides instead.
    if (!options.keyword && (!matched.length || (matched.length < 2 && matched.length * 2 < job.skills.length))) return drop("too few matching skills");
    const experience = experiencePoints(job, wants.years);
    if (experience === null) return drop("wrong experience level");
    // Two of two skills says less than five of five, so short lists are pulled towards the middle.
    const overlap = (matched.length + 0.5) / (job.skills.length + 1);
    // For a named role or skill: is it in the title, and does the job really list it?
    const listed = options.keyword && listsSkill(job.skills, options.keyword) ? 1 : 0;
    const proof = wants.skills.length ? 0.4 * listed + 0.6 * (job.skills.length ? overlap : 0.25) : listed;
    const skills = Math.round(options.keyword ? 10 + 25 * titleMatch(job.title, options.keyword) + 25 * proof : 60 * overlap);
    const unpaid = isUnpaid(job) ? 15 : 0;
    const locations = tidyPlaces(job.locations, asked.length ? asked : wants.city ? [cityName(wants.city)] : []);
    return [{ ...job, locations, matched, missing, points: { skills, experience, location }, score: skills + experience + location - unpaid, rank: 0 }];
  });

  const best = fitting.sort((a, b) => b.score - a.score || (a.portalRank ?? 99) - (b.portalRank ?? 99));
  return { jobs: best.slice(0, options.top ?? 3).map((job, i) => ({ ...job, rank: i + 1 })), fitting: best, checked: jobs.length, leftOut };
}

/** Nothing in the city asked for: where are such jobs instead? The user gets the numbers and decides. */
export function elsewhere(jobs: Job[], wants: Wants, keyword?: string): { place: string; jobs: number }[] {
  const places = new Map<string, number>();
  const add = (place: string) => places.set(place, (places.get(place) ?? 0) + 1);
  for (const job of rankJobs(jobs, { ...wants, city: null }, { keyword }).fitting) {
    if (isRemote(job)) add("Remote");
    else job.locations.filter((l) => /,\s*india$/i.test(l)).forEach((l) => add(cityName(l)));
  }
  return [...places].map(([place, n]) => ({ place, jobs: n })).sort((a, b) => b.jobs - a.jobs).slice(0, 3);
}
