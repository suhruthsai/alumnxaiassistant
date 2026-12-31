import { ratingFace, ratingLabel, ratings, type Rating } from "@/lib/ratings.ts";

/** Pressing the chosen one again takes the rating back. */
export function Feedback({ value, onRate, open }: { value: Rating | null; onRate: (rating: Rating | null) => void; open: boolean }) {
  return (
    <div className={`feedback${open && !value ? " open" : ""}`} role="group" aria-label="How do you feel about this reply?">
      {ratings.map((rating) => (
        <button key={rating} className={rating === value ? "chosen" : ""} onClick={() => onRate(rating === value ? null : rating)} aria-pressed={rating === value} aria-label={ratingLabel[rating]} title={ratingLabel[rating]}>
          <span aria-hidden="true">{ratingFace[rating]}</span>{(rating === value || (open && !value)) && <em>{ratingLabel[rating]}</em>}
        </button>
      ))}
    </div>
  );
}
