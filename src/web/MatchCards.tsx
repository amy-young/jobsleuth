import { type MutableRefObject, type RefObject, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Job, PostingFinding, Snapshot } from "../shared/snapshot";
import { FitChip, PayChip, PlaceLine, ScoreChip } from "./chips";
import { FIT_HINT, fitLabel, TOP_MATCH } from "./fit";
import type { RankedJob } from "./filterAndSortJobs";
import { hideMatch, putBack } from "./hiddenClient";
import { hiddenNotice, UNDO, undoStands } from "./hiddenText";
import { JobDetails } from "./JobDetails";
import { useSnapshotChange } from "./snapshotChange";

/** The match cards on screen, by job id: what focus goes back to. */
export type Cards = MutableRefObject<Map<string, HTMLButtonElement>>;
/** What opens a job's details in the cards' one dialog, for the screen above. */
export type Opener = MutableRefObject<((job: Job) => void) | null>;

/** Where focus goes when the dialog closes: the card for the job it showed, else the fallback. */
export function focusTarget<T>(cards: ReadonlyMap<string, T>, jobId: string | null, fallback: T | null): T | null {
  return (jobId !== null ? cards.get(jobId) : undefined) ?? fallback;
}

// The match cards, one per ranked job, in the order given, and the one details dialog they open. The match list and
// the overview both render these, so a card looks and behaves the same on both. Each card shows its fit rank, the
// company, the fit label (fit.ts: none without a known verdict and a score), the score chip, the Top match tag, the
// title, the reason line under it, the location line and the pay chip; every snapshot string is React text.
// The score's hint (FIT_HINT) shows on hover of the score and on keyboard focus of the card, and is every card's
// description for screen readers through one hidden copy; the icon and the visible hint are hidden from them, so the
// card's name reads rank, company, label, score, Top match, title, reason. Nothing inside the button is focusable.
// Each card is a button that opens the job's details in the one modal dialog. Escape and the close button both close
// it through the dialog's close event, which puts focus back on the card for that job: looked up by job id when the
// dialog closes, so it is the card on screen now, wherever a search or sort has moved it, else on `fallbackFocus`.
// The closed dialog keeps the last job's content, hidden, so opening never waits on that event. With no jobs there is
// no list, and the dialog stays.
// The dialog's "This job is closed" hides the job: the server answers the snapshot without it, which replaces the one
// shown (SnapshotChange), the dialog closes, and the Undo notice above the cards says which job was hidden, with focus on
// its Undo, inside the status region, so the hide is announced. Undo puts the job back and focuses its card, else the
// fallback. The notice stays until another hide or leaving the screen, and only while its job isn't among the snapshot's
// visible `jobs` again (undoStands), however it came back. `cards` lets the screen above focus a card, and `opener`
// open a job's details in the same dialog. A job JobSleuth's own posting check flagged shows what it found (`findings`).
export function MatchCards({
  ranked,
  jobs,
  targets,
  findings = [],
  fallbackFocus,
  cards: given,
  opener,
}: {
  ranked: RankedJob[];
  /** The snapshot's visible jobs, whatever is shown. */
  jobs: readonly Job[];
  targets: Snapshot["targets"];
  findings?: readonly PostingFinding[];
  fallbackFocus?: RefObject<HTMLElement>;
  cards?: Cards;
  opener?: Opener;
}) {
  const [openJob, setOpenJob] = useState<Job | null>(null);
  const [hidden, setHidden] = useState<{ job: Job; problem: string | null } | null>(null);
  const change = useSnapshotChange();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const own = useRef(new Map<string, HTMLButtonElement>());
  const cards = given ?? own;
  const openId = useRef<string | null>(null);
  const toUndo = useRef(false);
  const hintId = useId();

  const open = (job: Job) => {
    openId.current = job.id;
    // The content is in place before showModal, so the dialog opens with focus on its close button.
    flushSync(() => setOpenJob(job));
    dialogRef.current?.showModal();
  };
  if (opener) opener.current = open;
  const focusCard = (jobId: string | null) => focusTarget<HTMLElement>(cards.current, jobId, fallbackFocus?.current ?? null)?.focus();
  // The card is gone once its job is hidden, so the dialog then hands focus to Undo instead.
  const restoreFocus = () => {
    if (toUndo.current) undoRef.current?.focus();
    else focusCard(openId.current);
    toUndo.current = false;
  };
  const hide = async (job: Job) => {
    const done = await hideMatch(job.id, "marked_closed");
    if ("problem" in done) return done.problem;
    flushSync(() => {
      setHidden({ job, problem: null });
      change(done.answer);
    });
    // Closed while the server was asked, the dialog has no close to come, so focus goes to Undo now.
    if (dialogRef.current?.open) {
      toUndo.current = true;
      dialogRef.current.close();
    } else undoRef.current?.focus();
    return null;
  };
  const undo = async (job: Job) => {
    const done = await putBack(job.id);
    if ("problem" in done) {
      setHidden({ job, problem: done.problem });
      return;
    }
    flushSync(() => {
      setHidden(null);
      change(done.answer);
    });
    focusCard(job.id);
  };

  return (
    <>
      {/* Always on the page, so screen readers announce what is put in it. */}
      <div className="undo" role="status">
        {hidden && undoStands(hidden.job.id, jobs) && <UndoNotice job={hidden.job} problem={hidden.problem} undoRef={undoRef} onUndo={() => void undo(hidden.job)} />}
      </div>
      {ranked.length > 0 && (
        <>
          <ol className="grid">
            {ranked.map(({ job, rank, top }) => {
              const fit = fitLabel(job);
              return (
                <li key={job.id}>
                  <button
                    type="button"
                    className="job"
                    aria-haspopup="dialog"
                    aria-describedby={hintId}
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
                      {fit && <FitChip label={fit} />}
                      <ScoreChip score={job.score} />
                      <span className="scorehint" aria-hidden="true">
                        {FIT_HINT}
                      </span>
                      {top && <span className="toptag">{TOP_MATCH}</span>}
                    </span>
                    <span className="title">{job.title}</span>
                    {fit?.line && <span className="reason">{fit.line}</span>}
                    <PlaceLine job={job} />
                    <PayChip pay={job.pay} targets={targets} />
                  </button>
                </li>
              );
            })}
          </ol>
          <span id={hintId} hidden>
            {FIT_HINT}
          </span>
        </>
      )}
      <dialog ref={dialogRef} aria-labelledby="detail-title" onClose={restoreFocus}>
        {openJob && <JobDetails job={openJob} targets={targets} finding={findings.find(({ jobId }) => jobId === openJob.id)} onHide={hide} />}
      </dialog>
    </>
  );
}

/** Which job was just hidden, as text, with Undo, and why Undo failed when it did. Hook-free. */
export function UndoNotice({
  job,
  problem,
  undoRef,
  onUndo,
}: {
  job: Job;
  problem: string | null;
  undoRef?: RefObject<HTMLButtonElement>;
  onUndo: () => void;
}) {
  return (
    <p className="notice">
      <span>{hiddenNotice(job)}</span>{" "}
      <button ref={undoRef} type="button" className="clear" onClick={onUndo}>
        {UNDO}
      </button>
      {problem !== null && <span role="alert">{problem}</span>}
    </p>
  );
}
