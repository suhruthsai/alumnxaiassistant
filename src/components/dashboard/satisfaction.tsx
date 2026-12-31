import type { Split } from "@/lib/dashboard/analytics.ts";
import { ratingFace, ratingLabel, ratings, type Rating } from "@/lib/ratings.ts";
import { percent } from "./format.ts";

export const total = (s: Split) => s.happy + s.neutral + s.not_happy;

/** The same two badges everywhere: solid for a person, dashed outline for the AI. */
export const Source = ({ of }: { of: "human" | "ai" }) => <span className={`from ${of}`}>{of === "human" ? "Human provided" : "AI evaluated"}</span>;

function Bar({ split, name }: { split: Split; name: string }) {
  const all = total(split);
  if (!all) return <div className="bar-empty">None yet</div>;
  return (
    <div className="parts" role="group" aria-label={`${name}: ${ratings.map((r) => `${split[r]} ${ratingLabel[r]}`).join(", ")}`}>
      {ratings.filter((r) => split[r]).map((r) => (
        <div key={r} className={`part ${r}`} style={{ flexGrow: split[r] }} tabIndex={0} data-tip={`${ratingLabel[r]}: ${split[r]} of ${all} (${percent(split[r], all)})`}>
          {split[r] / all >= 0.14 && percent(split[r], all)}
        </div>
      ))}
    </div>
  );
}

export function Satisfaction({ human, ai, waiting }: { human: Split; ai: Split; waiting: number }) {
  const both = Object.fromEntries(ratings.map((r) => [r, human[r] + ai[r]])) as Split;
  const known = total(both);
  if (!known && !waiting) return <p className="none">No replies in this period.</p>;
  return (
    <>
      <ul className="legend">{ratings.map((r) => <li key={r}><i className={r} />{ratingLabel[r]}</li>)}</ul>
      <div className="mood">
        <span><strong>All replies</strong></span><Bar split={both} name="All replies" /><b>{known}</b>
        <span><Source of="human" /><small>The user pressed a button</small></span><Bar split={human} name="Human provided" /><b>{total(human)}</b>
        <span><Source of="ai" /><small>Judged from the chat, only when the user gave no rating</small></span><Bar split={ai} name="AI evaluated" /><b>{total(ai)}</b>
      </div>
      {!!waiting && <p className="note">{waiting} {waiting === 1 ? "reply is" : "replies are"} not rated yet. The AI judges a chat after it has been quiet for 2 minutes.</p>}
    </>
  );
}

/** Small counts for a table row. */
export function Faces({ split }: { split: Split }) {
  if (!total(split)) return <span className="dash-mark">–</span>;
  return <span className="faces">{ratings.filter((r) => split[r]).map((r) => <span key={r} title={ratingLabel[r]}><span role="img" aria-label={ratingLabel[r]}>{ratingFace[r]}</span> {split[r]}</span>)}</span>;
}

export const Verdict = ({ rating, of }: { rating: Rating; of: "human" | "ai" }) => <span className="verdict-line"><span aria-hidden="true">{ratingFace[rating]}</span> <strong>{ratingLabel[rating]}</strong> <Source of={of} /></span>;
