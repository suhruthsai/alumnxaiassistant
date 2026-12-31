import { query } from "../db.ts";
import { mentions } from "./skills.ts";

/**
 * Links a job to what Alumnx really offers. Both facts are read from the Knowledge Base,
 * so they change when the document changes and never depend on the model.
 */
export type Lesson = { skill: string; week: number; theme: string; chunkId: string };
export type Graduate = { name: string; role: string; company: string; chunkId: string };
type Row = { id: string; path: string; body: string };

const curriculum = () => query<Row>("select id, path, body from kb_chunks where path ilike '%week by week%' and body like 'Week: Week %' order by position");
const stories = () => query<Row>("select id, path, body from kb_chunks where path ilike '%success stories%' and body like '% said: %' order by position");

export function findLessons(weeks: Row[], skills: string[]): Lesson[] {
  return skills.flatMap((skill) => {
    const parsed = weeks.flatMap((w) => {
      const m = w.body.match(/^Week: Week (\d+)\. Theme and dates: (.+?) (?=[A-Z][a-z]{2} \d)/);
      return m ? [{ week: Number(m[1]), theme: m[2], chunkId: w.id, body: w.body }] : [];
    });
    // The week named after the skill beats a week that only mentions it.
    const hit = parsed.find((w) => mentions(w.theme, skill)) ?? parsed.find((w) => mentions(w.body, skill));
    return hit ? [{ skill, week: hit.week, theme: hit.theme, chunkId: hit.chunkId }] : [];
  });
}

const companyKey = (name: string) =>
  name.toLowerCase().replace(/\(.*?\)/g, " ").replace(/\b(private|pvt|limited|ltd|plc|inc|llp|technologies|india|marketplace|ai|systems)\b\.?/g, " ").replace(/[^a-z0-9]/g, "");

export function parseGraduates(rows: Row[]): Graduate[] {
  return rows.flatMap((row) =>
    row.body.split("\n").flatMap((line) => {
      const parts = line.split(" said: ")[0].split(", ");
      if (parts.length < 3 || !line.includes(" said: ")) return [];
      return [{ name: parts[0], role: parts.slice(1, -1).join(", "), company: parts.at(-1)!.replace(/\s*\(.*\)$/, ""), chunkId: row.id }];
    }),
  );
}

export const graduateAt = (graduates: Graduate[], company: string | null): Graduate | null =>
  (company && companyKey(company).length > 2 && graduates.find((g) => companyKey(g.company) === companyKey(company))) || null;

export async function alumnxLinks(jobs: { company: string | null; missing: string[] }[]): Promise<{ lessons: Lesson[]; graduate: Graduate | null }[]> {
  const [weeks, storyRows] = await Promise.all([curriculum(), stories()]);
  const graduates = parseGraduates(storyRows);
  return jobs.map((job) => ({ lessons: findLessons(weeks, job.missing), graduate: graduateAt(graduates, job.company) }));
}
