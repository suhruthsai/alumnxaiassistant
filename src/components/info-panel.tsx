import { Fragment } from "react";
import type { ChatMessage, StageUsage, Usage } from "@/lib/types.ts";
import type { Profile } from "@/lib/resume/profile.ts";
import { tokens, usd } from "./format.ts";
import { CloseIcon, ShieldIcon } from "./icons.tsx";

export const stageNames: Record<string, string> = {
  read_resume: "Read the resume",
  choose_tool: "Understand the question",
  search: "Search by meaning",
  write_reply: "Write the reply",
  judge_sentiment: "Judge sentiment",
};
const outcomes: Record<string, string> = {
  answered: "Answered from the Knowledge Base",
  partial: "Partly answered: some of it isn't in the Knowledge Base",
  not_in_kb: "Not in the Knowledge Base, so it didn't guess",
  small_talk: "No facts needed",
  contact: "Shared the Alumnx team's contact",
  jobs: "Real jobs from the Alumnx Jobs portal",
  no_jobs: "No jobs shown",
  blocked: "Stopped by the fact check, so it didn't guess",
};

export function Header({ title, onClose }: { title: string; onClose: () => void }) {
  return <header className="bar"><button className="icon-button" onClick={onClose} aria-label={`Close ${title}`}><CloseIcon /></button><h2>{title}</h2></header>;
}

/** Repeated steps, such as a rewrite, are added into one row. */
function byStage(stages: StageUsage[]) {
  return [...Map.groupBy(stages, (s) => s.stage)].map(([stage, calls]) => ({
    stage,
    calls: calls.length,
    model: [...new Set(calls.map((c) => c.model))].join(", "),
    input: calls.reduce((n, c) => n + c.inputTokens, 0),
    output: calls.reduce((n, c) => n + c.outputTokens, 0),
    cost: calls.reduce((n, c) => n + c.costUsd, 0),
    estimated: calls.some((c) => c.estimated),
  }));
}

function CostTable({ usage }: { usage: Usage }) {
  const rows = byStage(usage.stages);
  return (
    <>
      <table>
        <thead><tr><th>Step</th><th>In</th><th>Out</th><th>Cost</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.stage}>
              <td>{stageNames[r.stage] ?? r.stage}{r.calls > 1 && ` ×${r.calls}`}<small>{r.model}</small></td>
              <td>{tokens(r.input)}{r.estimated && "*"}</td><td>{tokens(r.output)}</td><td>{usd(r.cost)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td>Total</td><td>{tokens(usage.inputTokens)}</td><td>{tokens(usage.outputTokens)}</td><td>{usd(usage.costUsd)}</td></tr></tfoot>
      </table>
      <p className="hint">Costs are estimated from Google's list prices.{rows.some((r) => r.estimated) && " * Token count estimated: the search model doesn't report one."}</p>
    </>
  );
}

export function ProfilePanel({ profile, onClose, onDelete }: { profile: Profile | null; onClose: () => void; onDelete: () => void }) {
  return (
    <>
      <Header title="Your resume profile" onClose={onClose} />
      <div className="info-body">
        {!profile ? <p className="hint">No resume saved. Attach one with the paperclip to find jobs that fit you.</p> : (
          <>
            <section>
              <p className="headline">{profile.headline}</p>
              <p className="hint">{[profile.years ? `${profile.years} ${profile.years === 1 ? "year" : "years"} of experience` : "Fresher", profile.city].filter(Boolean).join(" · ")}</p>
            </section>
            {!!profile.skills.length && <section><h3>Skills</h3><ul className="skills">{profile.skills.map((s) => <li key={s} className="has">{s}</li>)}</ul></section>}
            {!!profile.experience.length && <section><h3>Experience</h3><ul className="facts">{profile.experience.map((e, i) => <li key={i}>{[e.title, e.company].filter(Boolean).join(", ")}<small>{e.period}</small></li>)}</ul></section>}
            {!!profile.education.length && <section><h3>Education</h3><ul className="facts">{profile.education.map((e, i) => <li key={i}>{[e.qualification, e.institution].filter(Boolean).join(", ")}<small>{e.year}</small></li>)}</ul></section>}
            {!!profile.certificates.length && <section><h3>Certificates</h3><ul className="facts">{profile.certificates.map((c) => <li key={c}>{c}</li>)}</ul></section>}
            <section>
              <p className="hint">Only this profile is kept. The file, your name, phone and email are not. Job results stay in the chat until you delete that chat.</p>
              <button className="danger" onClick={onDelete}>Delete my profile</button>
            </section>
          </>
        )}
      </div>
    </>
  );
}

export function MessageInfo({ message, onClose }: { message: ChatMessage; onClose: () => void }) {
  const { sources = [], checks = {}, usage, outcome, topic } = message;
  return (
    <>
      <Header title="Message info" onClose={onClose} />
      <div className="info-body">
        <section>
          <h3>Fact check</h3>
          <p className={`verdict ${outcome}`}><ShieldIcon size={18} />{outcomes[outcome ?? ""] ?? "Checked"}</p>
          <dl>
            {!!checks.verified && <><dt>Numbers matched to the source</dt><dd>{checks.verified}</dd></>}
            <dt>Topic</dt><dd>{topic ?? "Others"}</dd>
            {checks.searchedFor && <><dt>Searched for</dt><dd>{checks.searchedFor}</dd></>}
            {checks.portal && (
              <>
                <dt>Jobs checked on the portal</dt><dd>{checks.portal.checked}</dd>
                {Object.entries(checks.portal.leftOut).map(([why, n]) => <Fragment key={why}><dt>Left out: {why}</dt><dd>{n}</dd></Fragment>)}
                <dt>How jobs are ranked</dt><dd>Skills 60, experience 25, location 15. The same resume always gets the same order.</dd>
              </>
            )}
            {!!checks.rewrites && <><dt>Corrected before sending</dt><dd>{checks.problems?.join("; ")}</dd></>}
          </dl>
        </section>
        {!!sources.length && (
          <section>
            <h3>Where this came from</h3>
            {sources.map((s, i) => <details key={s.id} open={i === 0}><summary>{s.path.replaceAll(" > ", " › ")}</summary><p>{s.body}</p></details>)}
          </section>
        )}
        {usage && <section><h3>Tokens and cost</h3><CostTable usage={usage} /></section>}
      </div>
    </>
  );
}

export function ChatInfo({ messages, onClose, onOpen }: { messages: ChatMessage[]; onClose: () => void; onOpen: (id: string) => void }) {
  const replies = messages.filter((m) => m.usage);
  const stages = replies.flatMap((m) => m.usage!.stages);
  const sum = (key: "inputTokens" | "outputTokens" | "costUsd") => replies.reduce((n, m) => n + m.usage![key], 0);
  const usage: Usage = { stages, inputTokens: sum("inputTokens"), outputTokens: sum("outputTokens"), costUsd: sum("costUsd") };
  return (
    <>
      <Header title="Chat info" onClose={onClose} />
      <div className="info-body">
        <p className="hint">This chat is with an AI assistant and appears on the open dashboard, so please don't share private details.</p>
        {!replies.length ? <p className="hint">Send a message to see its tokens and cost here.</p> : (
          <>
            <section className="totals">
              <div><strong>{replies.length}</strong><span>{replies.length === 1 ? "question" : "questions"}</span></div>
              <div><strong>{tokens(usage.inputTokens + usage.outputTokens)}</strong><span>tokens</span></div>
              <div><strong>{usd(usage.costUsd)}</strong><span>estimated cost</span></div>
            </section>
            <section><h3>By step</h3><CostTable usage={usage} /></section>
            <section>
              <h3>By question</h3>
              <ul className="queries">
                {replies.map((m) => (
                  <li key={m.id}><button onClick={() => onOpen(m.id)}><span>{messages[messages.indexOf(m) - 1]?.content ?? "Message"}</span><small>{tokens(m.usage!.inputTokens)} in · {tokens(m.usage!.outputTokens)} out · {usd(m.usage!.costUsd)}</small></button></li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </>
  );
}
