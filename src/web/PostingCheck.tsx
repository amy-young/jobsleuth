import { type RefObject, useCallback, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { CheckedJob, PostingCheck as Check, PostingCheckAnswer } from "../shared/postingCheck";
import { isGoing } from "../shared/run";
import { type Job, uncheckedJobs } from "../shared/snapshot";
import { fetchSnapshot } from "./fetchSnapshot";
import { fetchPostingCheck, startPostingCheck } from "./postingCheckClient";
import { useRun } from "./RunContext";
import { runButtonReason } from "./runText";
import { useSessionState } from "./sessionState";
import { useSnapshotChange } from "./snapshotChange";
import { UncheckedPostings } from "./UncheckedPostings";
import { CHECK_BUTTON, CHECK_CLOSE, checkedName, checkingText, endingText } from "./uncheckedText";

const POLL_MS = 1_000;

/**
 * The unchecked postings notice on Job matches, with Check them now under it: JobSleuth's own hidden-text check of those
 * postings, with no Claude. The button names the jobs by id; the server looks up their links. It is off, with the
 * reason beside it, while a run goes or without the job-search folder, as Check for closed jobs is; while the check
 * works it stays focusable but does nothing (aria-disabled, described by the status line), and the status line, always on the page, says "Checking 3 of 10…". Then the same line says how it
 * ended: flagged jobs name themselves as link-styled buttons that open their details (`onOpen`, focus coming back to the
 * name), or as text when hidden since; ones that didn't load are listed by name. Close puts the ending away (`onClose`).
 * The ending keeps the box drawn after the last posting is cleared, until it is closed. A refusal is an alert. Every
 * name is React text. Hook-free but for ids.
 */
export function PostingCheckView({
  jobs,
  check,
  reason,
  problem,
  onCheck,
  onOpen,
  onClose,
  checkRef,
  closeRef,
}: {
  /** The snapshot's visible jobs: the notice counts those that need a check, and a flagged name opens one of them. */
  jobs: readonly Job[];
  /** The check to show: going, or ended and not closed. */
  check: Check | null;
  /** Why no check may start now, or null. */
  reason: string | null;
  problem: string | null;
  onCheck: (jobIds: string[]) => void;
  onOpen: (job: Job, from: HTMLElement) => void;
  onClose: () => void;
  checkRef?: RefObject<HTMLButtonElement>;
  closeRef?: RefObject<HTMLButtonElement>;
}) {
  const reasonId = useId();
  const statusId = useId();
  const unchecked = uncheckedJobs(jobs);
  const checking = check?.status === "checking";
  return (
    <UncheckedPostings count={unchecked.length}>
      {(unchecked.length > 0 || check !== null) && (
        <>
          {unchecked.length > 0 && (
            <p className="checknow">
              <button
                ref={checkRef}
                type="button"
                className="secondary"
                disabled={!checking && reason !== null}
                aria-disabled={checking || undefined}
                aria-describedby={checking ? statusId : reason !== null ? reasonId : undefined}
                onClick={() => !checking && onCheck(unchecked.map(({ id }) => id))}
              >
                {CHECK_BUTTON}
              </button>
              {!checking && reason !== null && <span id={reasonId}>{reason}</span>}
            </p>
          )}
          {problem !== null && <p role="alert">{problem}</p>}
          <div id={statusId} className="checkstatus" role="status">
            {check?.status === "checking" && <p>{checkingText(check.at, check.total)}</p>}
            {check?.status === "done" && <CheckEnding check={check} jobs={jobs} onOpen={onOpen} onClose={onClose} closeRef={closeRef} />}
          </div>
        </>
      )}
    </UncheckedPostings>
  );
}

/** How a posting check ended, in its words (endingText), with the jobs it names and Close. Hook-free. */
export function CheckEnding({
  check,
  jobs,
  onOpen,
  onClose,
  closeRef,
}: {
  check: Check;
  jobs: readonly Job[];
  onOpen: (job: Job, from: HTMLElement) => void;
  onClose: () => void;
  closeRef?: RefObject<HTMLButtonElement>;
}) {
  const words = endingText(check);
  const byId = new Map(jobs.map((job) => [job.id, job]));
  const opener = (named: CheckedJob) => {
    const job = byId.get(named.id);
    return job ? (
      <button type="button" className="clear" aria-haspopup="dialog" onClick={(e) => onOpen(job, e.currentTarget)}>
        {checkedName(named)}
      </button>
    ) : (
      <span>{checkedName(named)}</span>
    );
  };
  return (
    <>
      {(words.clear || words.flagged) && <p>{[words.clear, words.flagged].filter(Boolean).join(" ")}</p>}
      {check.flagged.length > 0 && <CheckedList named={check.flagged} show={opener} />}
      {words.unloaded && <p>{words.unloaded}</p>}
      {check.unloaded.length > 0 && <CheckedList named={check.unloaded} show={(named) => <span>{checkedName(named)}</span>} />}
      <p>
        <button ref={closeRef} type="button" className="secondary" onClick={onClose}>
          {CHECK_CLOSE}
        </button>
      </p>
    </>
  );
}

function CheckedList({ named, show }: { named: CheckedJob[]; show: (named: CheckedJob) => JSX.Element }) {
  return (
    <ul className="checked">
      {named.map((one) => (
        <li key={one.id}>{show(one)}</li>
      ))}
    </ul>
  );
}

// Follows the check on the server: once when shown and whenever the page is looked at, so a reload picks up a check in
// progress, and every second while one goes. When one this page watched ends, the snapshot is fetched again and shown
// as hide and Put back show theirs, so the count and the details follow what was kept; when focus was on Check them
// now, which goes once every posting is clear, it moves to the ending's Close, so it never falls to the page. A closed
// ending stays closed for the tab (sessionStorage), and Close moves focus to `fallbackFocus`.
export function PostingCheck({
  jobs,
  onOpen,
  fallbackFocus,
}: {
  jobs: readonly Job[];
  onOpen: (job: Job, from: HTMLElement) => void;
  fallbackFocus: RefObject<HTMLElement>;
}) {
  const { answer: runAnswer } = useRun();
  const change = useSnapshotChange();
  const [answer, setAnswer] = useState<PostingCheckAnswer | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [dismissed, setDismissed] = useSessionState<string | null>("jobsleuth.check.dismissed", (value) => (typeof value === "string" ? value : null));
  const watched = useRef(false);
  const checkRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const hear = useCallback(
    (next: PostingCheckAnswer) => {
      const going = next.check?.status === "checking";
      const ended = !going && watched.current;
      watched.current = going;
      if (!ended) {
        setAnswer(next);
        return;
      }
      const refocus = checkRef.current !== null && document.activeElement === checkRef.current;
      flushSync(() => setAnswer(next));
      if (refocus) closeRef.current?.focus();
      void fetchSnapshot().then((loaded) => "snapshot" in loaded && change(loaded), () => {});
    },
    [change],
  );
  const refresh = useCallback(() => fetchPostingCheck().then(hear, (err: Error) => setProblem(err.message)), [hear]);

  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  const check = answer?.check ?? null;
  const going = check?.status === "checking";
  useEffect(() => {
    if (!going) return;
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [going, refresh]);

  const run = runAnswer?.run;
  return (
    <PostingCheckView
      jobs={jobs}
      check={check && !going && check.id === dismissed ? null : check}
      reason={answer?.unavailable ?? (run && isGoing(run) ? runButtonReason(runAnswer) : null)}
      problem={problem}
      onCheck={(ids) =>
        void startPostingCheck(ids).then(
          (next) => {
            setProblem(null);
            hear(next);
          },
          (err: Error) => {
            setProblem(err.message);
            void refresh();
          },
        )
      }
      onOpen={onOpen}
      onClose={() => {
        setDismissed(check?.id ?? null);
        fallbackFocus.current?.focus();
      }}
      checkRef={checkRef}
      closeRef={closeRef}
    />
  );
}
