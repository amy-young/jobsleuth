import { type RefObject, useId, useState } from "react";
import type { CheckedJob, PostingCheck as Check } from "../shared/run";
import type { Job } from "../shared/snapshot";
import { useRun } from "./RunContext";
import { runButtonReason } from "./runText";
import { CHECK_BUTTON, CHECK_CLOSE, checkedName, checkingText, endingText } from "./uncheckedText";

// Check them now, under the unchecked postings notice on Job matches (UncheckedPostings): JobSleuth's own check of
// those postings, with no Claude. The button names the jobs by id; the server looks up their links. It is off, with the
// reason beside it, while a run is going or can't start; while the check works it stays focusable but aria-disabled,
// and the status line says "Checking 3 of 10…". Then the same line says how it ended: flagged jobs name themselves as
// link-styled buttons that open their details (`onOpen`), or as text when hidden since; ones that didn't load are listed
// by name. Close puts the ending away and focus on `fallbackFocus`. Every name is React text.
export function PostingCheck({
  unchecked,
  jobs,
  onOpen,
  fallbackFocus,
}: {
  /** The visible jobs that still need a check (uncheckedJobs). */
  unchecked: readonly Job[];
  /** The snapshot's visible jobs, which a flagged name opens. */
  jobs: readonly Job[];
  onOpen: (job: Job) => void;
  fallbackFocus: RefObject<HTMLElement>;
}) {
  const { answer, shownCheck: check, checkPostings, dismissCheck } = useRun();
  const [refusal, setRefusal] = useState<string | null>(null);
  const reasonId = useId();
  const statusId = useId();
  const checking = check?.status === "checking";
  const reason = checking ? null : runButtonReason(answer);
  const off = checking || reason !== null;
  const go = async () => {
    setRefusal(null);
    setRefusal(await checkPostings(unchecked.map(({ id }) => id)));
  };
  const close = () => {
    dismissCheck();
    fallbackFocus.current?.focus();
  };
  return (
    <>
      {unchecked.length > 0 && (
        <p className="checknow">
          <button
            type="button"
            className="secondary"
            aria-disabled={off || undefined}
            aria-describedby={checking ? statusId : reason !== null ? reasonId : undefined}
            onClick={() => {
              if (!off) void go();
            }}
          >
            {CHECK_BUTTON}
          </button>
          {reason !== null && <span id={reasonId}>{reason}</span>}
        </p>
      )}
      {refusal !== null && <p role="alert">{refusal}</p>}
      <div id={statusId} className="checkstatus" role="status">
        {check?.status === "checking" && <p>{checkingText(check.at, check.total)}</p>}
        {check?.status === "done" && <CheckEnding check={check} jobs={jobs} onOpen={onOpen} onClose={close} />}
      </div>
    </>
  );
}

/** How a posting check ended, in its words (endingText), with the jobs it names and Close. Hook-free. */
export function CheckEnding({ check, jobs, onOpen, onClose }: { check: Check; jobs: readonly Job[]; onOpen: (job: Job) => void; onClose: () => void }) {
  const words = endingText(check);
  const byId = new Map(jobs.map((job) => [job.id, job]));
  const opener = (named: CheckedJob) => {
    const job = byId.get(named.id);
    return job ? (
      <button type="button" className="clear" aria-haspopup="dialog" onClick={() => onOpen(job)}>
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
        <button type="button" className="secondary" onClick={onClose}>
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
