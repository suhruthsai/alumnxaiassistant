/** Turns the portal's plain-text results into data. Anything that doesn't look like a portal job is dropped. */
export type Job = {
  id: string;
  url: string;
  title: string;
  company: string | null;
  mode: string | null;
  locations: string[];
  experience: string;
  minYears: number;
  maxYears: number | null;
  skills: string[];
  /** Position in the portal's own resume results, or null if only a keyword search found it. */
  portalRank: number | null;
};

const field = (text: string, name: string) => text.match(new RegExp(`${name}: (.*?)(?= \\| (?:Mode|Location|Experience|Skills): |\\n|$)`))?.[1].trim() ?? "";

export function parseYears(text: string): { minYears: number; maxYears: number | null } {
  if (/fresher/i.test(text)) return { minYears: 0, maxYears: 1 };
  const range = text.match(/(\d+)\s*-\s*(\d+)/);
  if (range) return { minYears: Number(range[1]), maxYears: Number(range[2]) };
  return { minYears: Number(text.match(/\d+/)?.[0] ?? 0), maxYears: null };
}

export function parseJobs(text: string, fromResumeSearch: boolean): Job[] {
  return text.split(/\n(?=\d+\. \*\*)/).flatMap((entry) => {
    const head = entry.match(/(\d+)\. \*\*(.+?)\*\*(?: at (.+))?/);
    // Only the portal's own job pages are accepted, so a poisoned listing cannot plant another link.
    const link = entry.match(/Apply: (https:\/\/alumnx\.com\/jobs\/([\w-]+))\s*$/m);
    if (!head || !link) return [];
    const experience = field(entry, "Experience") || "Not stated";
    return [
      {
        id: link[2],
        url: link[1],
        title: head[2].trim().slice(0, 120),
        company: head[3]?.trim().slice(0, 80) ?? null,
        mode: field(entry, "Mode").toLowerCase() || null,
        locations: [...new Set(field(entry, "Location").split("|").map((l) => l.trim()).filter(Boolean))],
        experience,
        ...parseYears(experience),
        skills: field(entry, "Skills").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 12),
        portalRank: fromResumeSearch ? Number(head[1]) : null,
      },
    ];
  });
}

/** The two searches return different details about the same job, so together they give the full picture. */
export function mergeJobs(...lists: Job[][]): Job[] {
  const jobs = new Map<string, Job>();
  for (const job of lists.flat()) {
    const known = jobs.get(job.id);
    jobs.set(
      job.id,
      !known
        ? job
        : {
            ...known,
            company: known.company ?? job.company,
            mode: known.mode ?? job.mode,
            skills: known.skills.length ? known.skills : job.skills,
            portalRank: known.portalRank ?? job.portalRank,
          },
    );
  }
  return [...jobs.values()];
}
