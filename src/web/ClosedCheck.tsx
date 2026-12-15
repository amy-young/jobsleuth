import { type RefObject, useCallback, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type ClosedCheck, type ClosedCheckAnswer, isChecking } from "../shared/closedCheck";
import { isGoing } from "../shared/run";
import type { Job } from "../shared/snapshot";
import { fetchClosedCheck, startClosedCheck, stopClosedCheck } from "./closedCheckClient";
import { CHECK_CAVEAT, CHECK_FOR_CLOSED, checkJobGroups, checkStatus, SHOW_CHECK_JOBS, STOP_CHECK } from "./closedCheckText";
import { fetchSnapshot } from "./fetchSnapshot";
import { hiddenName } from "./hiddenText";
import { useRun } from "./RunContext";
import { runButtonReason } from "./runText";
import { useSnapshotChange } from "./snapshotChange";

const POLL_MS = 1_000;

/**
 * Check for closed jobs, as Job matches shows it, from what it is given. The button is off, with its reason beside it, while a run
 * goes or without the job-search folder; while a check goes it stays focusable but does nothing, and Stop is beside it
 * (doing nothing once pressed, so focus stays on it).
 * The caveat is always under it. The status line is always on the page, so the progress and the ending are announced;
 * a refusal is an alert. Under an ending that names jobs it couldn't check, on sites that don't say, or skipped for a
 * slow-down, "Show these jobs" opens them by group (CheckJobs).
 */
export function ClosedCheckView({
  answer,
  jobs,
  onOpen,
  runReason,
  problem,
  onCheck,
  onStop,
  checkRef,
  stopRef,
}: {
  answer: ClosedCheckAnswer | null;
  /** The snapshot's visible jobs: a job the ending names is listed only while it is one of them. */
  jobs: readonly Job[];
  /** Opens a job's details; focus goes back to `from` when they close. */
  onOpen: (job: Job, from: HTMLElement) => void;
  /** Why no check may start because of a run, or null. */
  runReason: string | null;
  problem: string | null;
  onCheck: () => void;
  onStop: () => void;
  checkRef?: RefObject<HTMLButtonElement>;
  stopRef?: RefObject<HTMLButtonElement>;
}) {
  const reasonId = useId();
  const caveatId = useId();
  const check = answer?.check ?? null;
  const going = isChecking(check);
  const reason = answer?.unavailable ?? runReason;
  return (
    <div className="closedcheck">
      <div className="runbuttons">
        <button
          ref={checkRef}
          type="button"
          className="secondary"
          disabled={!going && reason !== null}
          aria-disabled={going || undefined}
          aria-describedby={!going && reason !== null ? `${reasonId} ${caveatId}` : caveatId}
          onClick={() => !going && onCheck()}
        >
          {CHECK_FOR_CLOSED}
        </button>
        {going && (
          <button
            ref={stopRef}
            type="button"
            className="secondary"
            aria-disabled={check!.status === "stopping" || undefined}
            onClick={() => check!.status === "checking" && onStop()}
          >
            {STOP_CHECK}
          </button>
        )}
        {!going && reason !== null && <span id={reasonId}>{reason}</span>}
      </div>
      <p id={caveatId} className="sub">
        {CHECK_CAVEAT}
      </p>
      <p className="checkstatus" role="status">
        {checkStatus(check)}
      </p>
      {problem !== null && <p role="alert">{problem}</p>}
      {check?.status === "ended" && <CheckJobs check={check} jobs={jobs} onOpen={onOpen} />}
    </div>
  );
}

/** The groups of an ended check's jobs to list: each job by its id among the visible jobs, so one hidden or gone since is left out, and a group left with none goes. */
export function listedCheckJobs(check: ClosedCheck, jobs: readonly Job[]): { heading: string; jobs: Job[] }[] {
  const byId = new Map(jobs.map((job) => [job.id, job]));
  return checkJobGroups(check)
    .map(({ heading, jobs: ids }) => ({ heading, jobs: ids.flatMap((id) => byId.get(id) ?? []) }))
    .filter(({ jobs: listed }) => listed.length > 0);
}

/**
 * "Show these jobs", a disclosure button styled as Hidden jobs (N), closed at first, opening the jobs an ended check
 * names (listedCheckJobs); with none to list, there is no button.
 */
function CheckJobs({ check, jobs, onOpen }: { check: ClosedCheck; jobs: readonly Job[]; onOpen: (job: Job, from: HTMLElement) => void }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const groups = listedCheckJobs(check, jobs);
  if (groups.length === 0) return null;
  return (
    <div className="checkjobs">
      <button type="button" className="toggle" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
        {SHOW_CHECK_JOBS}
      </button>
      <div id={listId} hidden={!open}>
        <CheckJobList groups={groups} onOpen={onOpen} />
      </div>
    </div>
  );
}

/** Each group under its h3, each job "Company — Title" as a button that opens its details. Hook-free. */
export function CheckJobList({ groups, onOpen }: { groups: { heading: string; jobs: Job[] }[]; onOpen: (job: Job, from: HTMLElement) => void }) {
  return (
    <>
      {groups.map(({ heading, jobs }) => (
        <section key={heading}>
          <h3>{heading}</h3>
          <ul>
            {jobs.map((job) => (
              <li key={job.id}>
                <button type="button" className="clear" onClick={(e) => onOpen(job, e.currentTarget)}>
                  {hiddenName(job)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

// Follows the check on the server: once when shown and whenever the page is looked at, so a reload picks up a check
// in progress, and every second while one goes. When one this page watched ends having hidden jobs, the snapshot is
// fetched again and shown as hide and Put back show theirs, so the cards and Hidden jobs follow the server.
export function ClosedCheck({ jobs, onOpen }: { jobs: readonly Job[]; onOpen: (job: Job, from: HTMLElement) => void }) {
  const { answer: runAnswer } = useRun();
  const change = useSnapshotChange();
  const [answer, setAnswer] = useState<ClosedCheckAnswer | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const checkRef = useRef<HTMLButtonElement>(null);
  const stopRef = useRef<HTMLButtonElement>(null);
  const watched = useRef(false);

  const hear = useCallback(
    (next: ClosedCheckAnswer) => {
      const check = next.check;
      if (isChecking(check) || !watched.current || !check) {
        if (isChecking(check)) watched.current = true;
        setAnswer(next);
        return;
      }
      // A check this page watched has ended: Stop goes, so focus on it moves to the button.
      watched.current = false;
      const refocus = stopRef.current !== null && document.activeElement === stopRef.current;
      flushSync(() => setAnswer(next));
      if (refocus) checkRef.current?.focus();
      if (check.closed > 0) void fetchSnapshot().then((loaded) => "snapshot" in loaded && change(loaded), () => {});
    },
    [change],
  );
  const refresh = useCallback(() => fetchClosedCheck().then(hear, (err: Error) => setProblem(err.message)), [hear]);

  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  const going = isChecking(answer?.check ?? null);
  useEffect(() => {
    if (!going) return;
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [going, refresh]);
  const send = (request: Promise<ClosedCheckAnswer>) =>
    request.then(
      (next) => {
        setProblem(null);
        hear(next);
      },
      (err: Error) => {
        setProblem(err.message);
        void refresh();
      },
    );
  const run = runAnswer?.run;
  return (
    <ClosedCheckView
      answer={answer}
      jobs={jobs}
      onOpen={onOpen}
      runReason={run && isGoing(run) ? runButtonReason(runAnswer) : null}
      problem={problem}
      onCheck={() => void send(startClosedCheck())}
      onStop={() => void send(stopClosedCheck())}
      checkRef={checkRef}
      stopRef={stopRef}
    />
  );
}
