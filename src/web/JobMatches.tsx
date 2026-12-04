import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Job, LoadedSnapshot } from "../shared/snapshot";
import { PayChip, PlaceLine, ScoreChip } from "./chips";
import { JobDetails } from "./JobDetails";
import { rankJobs } from "./rankJobs";

/** How full the fit bar is, in percent: empty when the job is not scored. */
export function fitWidth(score: number | null): number {
  return score === null ? 0 : Math.min(100, Math.max(0, score));
}

// The job matches screen: the snapshot's jobs ranked by fit, one card each, with the location line and its chip
// under the title. Every snapshot string is React text.
// The frame around it names the screen and says when the data is the demo.
// Each card is a button that opens the job's details in the one modal dialog. Escape and the close button both close
// it through the dialog's close event, which puts focus back on the card that opened it. The closed dialog keeps the
// last job's content, hidden, so opening never waits on that event.
export function JobMatches({ snapshot }: LoadedSnapshot) {
  const [openJob, setOpenJob] = useState<Job | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);

  const open = (job: Job, opener: HTMLButtonElement) => {
    openerRef.current = opener;
    // The content is in place before showModal, so the dialog opens with focus on its close button.
    flushSync(() => setOpenJob(job));
    dialogRef.current?.showModal();
  };

  return (
    <>
      <ol className="grid">
        {rankJobs(snapshot.jobs).map((job, i) => (
          <li key={job.id}>
            <button
              type="button"
              className="job"
              aria-haspopup="dialog"
              onClick={(e) => open(job, e.currentTarget)}
            >
              <span className="cardtop">
                <span className="company">
                  <span className="rank">#{i + 1}</span> {job.company}
                </span>
                <ScoreChip score={job.score} />
              </span>
              <span className="title">{job.title}</span>
              <PlaceLine job={job} />
              <span className="track" aria-hidden="true">
                <i style={{ width: `${fitWidth(job.score)}%` }} />
              </span>
              <PayChip pay={job.pay} targets={snapshot.targets} />
            </button>
          </li>
        ))}
      </ol>
      <dialog ref={dialogRef} aria-labelledby="detail-title" onClose={() => openerRef.current?.focus()}>
        {openJob && <JobDetails job={openJob} targets={snapshot.targets} />}
      </dialog>
    </>
  );
}
