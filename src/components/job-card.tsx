import type { JobCard } from "@/lib/jobs/find.ts";
import { CalendarIcon, CapIcon } from "./icons.tsx";

/** The first place is the one asked for. The others follow in brackets, so nobody mistakes them for it. */
function places(all: string[]): string {
  const [first, ...others] = all.filter((place) => place !== "India" || all.length === 1);
  return others.length ? `${first}, also ${others.map((place) => place.replace(/, India$/, "")).join(", ")}` : (first ?? "");
}

export function JobCards({ jobs }: { jobs: JobCard[] }) {
  return (
    <ul className="jobs" aria-label="Jobs that fit">
      {jobs.map((job) => (
        <li key={job.id} className="job">
          <div className="job-head">
            <div><h3>{job.title}</h3><p>{[job.company, job.mode === "remote" ? `Remote (${places(job.locations)})` : places(job.locations), job.experience, job.mode === "hybrid" ? "hybrid" : null].filter(Boolean).join(" · ")}</p></div>
            {job.personal && <span className="score" title={`Skills ${job.points.skills} of 60, experience ${job.points.experience} of 25, location ${job.points.location} of 15`}>{job.score}<small>/100</small></span>}
          </div>
          {!!(job.matched.length + job.missing.length) && (
            <ul className="skills">
              {job.matched.map((s) => <li key={s} className="has">✓ {s}</li>)}
              {job.missing.map((s) => <li key={s} className={job.personal ? "lacks" : "listed"}>{job.personal && "+ "}{s}</li>)}
            </ul>
          )}
          {(!!job.lessons.length || job.graduate) && (
            <div className="alumnx">
              <CapIcon />
              <div>
                {job.lessons.slice(0, 2).map((l) => <p key={l.skill}><strong>{l.skill}</strong> is taught in Week {l.week} of the AI FDE Accelerator</p>)}
                {job.graduate && <p>Alumnx success story: <strong>{job.graduate.name}</strong>, {job.graduate.role} at {job.graduate.company}</p>}
              </div>
            </div>
          )}
          {job.graduatesIn && <p className="joining"><CalendarIcon />You graduate in {job.graduatesIn}, so check the joining date.</p>}
          <div className="job-foot">
            <a className="apply" href={job.url} target="_blank" rel="noopener noreferrer">View and apply</a>
            {job.portalRank && <span>Portal rank {job.portalRank} → our rank {job.rank}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}
