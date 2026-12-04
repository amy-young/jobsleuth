import type { Job, Snapshot } from "../shared/snapshot";
import { locationChip, placeText } from "./location";
import { payChip } from "./pay";

// The markup of each chip and of the place line, shared by the match card and the details dialog.
// The words and tones come from pay.ts and location.ts; every snapshot string is React text.

export function ScoreChip({ score }: { score: number | null }) {
  return score === null ? <span className="score none">Not scored</span> : <span className="score">{score} fit</span>;
}

export function PayChip({ pay, targets }: { pay: Job["pay"]; targets: Snapshot["targets"] }) {
  const chip = payChip(pay, targets);
  return <span className={`paychip ${chip.tone}`}>{chip.label ? `${chip.text} · ${chip.label}` : chip.text}</span>;
}

/** The pin, the job's location and its location chip. */
export function PlaceLine({ job }: { job: Pick<Job, "location" | "locationVerdict" | "locationFlag"> }) {
  const chip = locationChip(job);
  return (
    <span className="place">
      <span>
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21z" />
          <circle cx="12" cy="9.5" r="2.5" />
        </svg>
        {placeText(job.location)}
      </span>
      <span className={`flag ${chip.tone}`}>{chip.text}</span>
    </span>
  );
}
