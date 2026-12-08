import { type RefObject, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Job, Snapshot } from "../shared/snapshot";
import { PayChip, PlaceLine, ScoreChip } from "./chips";
import type { RankedJob } from "./filterAndSortJobs";
import { JobDetails } from "./JobDetails";

/** How full the fit bar is, in percent: empty when the job is not scored. */
export function fitWidth(score: number | null): number {
  return score === null ? 0 : Math.min(100, Math.max(0, score));
}

/** Where focus goes when the dialog closes: the card for the job it showed, else the fallback. */
export function focusTarget<T>(cards: ReadonlyMap<string, T>, jobId: string | null, fallback: T | null): T | null {
  return (jobId !== null ? cards.get(jobId) : undefined) ?? fallback;
}

// The match cards, one per ranked job, in the order given, and the one details dialog they open. The match list and
// the overview both render these, so a card looks and behaves the same on both. Each card shows its fit rank, the
// company, the score chip, the title, the location line, a fit bar and the pay chip; every snapshot string is React text.
// Each card is a button that opens the job's details in the one modal dialog. Escape and the close button both close
// it through the dialog's close event, which puts focus back on the card for that job: looked up by job id when the
// dialog closes, so it is the card on screen now, wherever a search or sort has moved it, else on `fallbackFocus`.
// The closed dialog keeps the last job's content, hidden, so opening never waits on that event. With no jobs there is
// no list, and the dialog stays.
export function MatchCards({
  ranked,
  targets,
  fallbackFocus,
}: {
  ranked: RankedJob[];
  targets: Snapshot["targets"];
  fallbackFocus?: RefObject<HTMLElement>;
}) {
  const [openJob, setOpenJob] = useState<Job | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cards = useRef(new Map<string, HTMLButtonElement>());
  const openId = useRef<string | null>(null);

  const open = (job: Job) => {
    openId.current = job.id;
    // The content is in place before showModal, so the dialog opens with focus on its close button.
    flushSync(() => setOpenJob(job));
    dialogRef.current?.showModal();
  };
  const restoreFocus = () =>
    focusTarget<HTMLElement>(cards.current, openId.current, fallbackFocus?.current ?? null)?.focus();

  return (
    <>
      {ranked.length > 0 && (
        <ol className="grid">
          {ranked.map(({ job, rank }) => (
            <li key={job.id}>
              <button
                type="button"
                className="job"
                aria-haspopup="dialog"
                ref={(el) => {
                  if (el) cards.current.set(job.id, el);
                  else cards.current.delete(job.id);
                }}
                onClick={() => open(job)}
              >
                <span className="cardtop">
                  <span className="company">
                    <span className="rank">#{rank}</span> {job.company}
                  </span>
                  <ScoreChip score={job.score} />
                </span>
                <span className="title">{job.title}</span>
                <PlaceLine job={job} />
                <span className="track" aria-hidden="true">
                  <i style={{ width: `${fitWidth(job.score)}%` }} />
                </span>
                <PayChip pay={job.pay} targets={targets} />
              </button>
            </li>
          ))}
        </ol>
      )}
      <dialog ref={dialogRef} aria-labelledby="detail-title" onClose={restoreFocus}>
        {openJob && <JobDetails job={openJob} targets={targets} />}
      </dialog>
    </>
  );
}
