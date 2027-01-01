import { useEffect, useId, useRef, useState } from "react";
import { MAX_PASTED, type Run, RUN_TYPES } from "../shared/run";
import { type Job, type Snapshot, waitingToScore } from "../shared/snapshot";
import { ADD_START, addOutcome, OPEN_JOB, PASTE_HINT, PASTE_LABEL } from "./addJobText";
import { ExternalLink } from "./chips";
import { applyToMatch } from "./JobDetails";
import { type RunState, useRun } from "./RunContext";
import { ScoreButton } from "./RunControls";
import { applyReason, runButtonReason } from "./runText";
import { jobHref } from "./screens";

/**
 * The box for a posting's text, under a read that failed: its label over a textarea of at most MAX_PASTED characters,
 * the hint it points to, then Add it, which submits it (as Enter on the button does), off with `reason` (runButtonReason's)
 * beside it. Hook-free, so a test can render it.
 */
export function PasteBox({ id, text, onTextChange, reason, onStart }: { id: string; text: string; onTextChange: (text: string) => void; reason: string | null; onStart: () => void }) {
  const reasonId = `${id}-off`;
  return (
    <form
      className="pastebox"
      onSubmit={(e) => {
        e.preventDefault();
        onStart();
      }}
    >
      <label>
        <span>{PASTE_LABEL}</span>
        <textarea value={text} maxLength={MAX_PASTED} rows={8} aria-describedby={`${id}-hint`} onChange={(e) => onTextChange(e.target.value)} />
      </label>
      <p className="sub" id={`${id}-hint`}>
        {PASTE_HINT}
      </p>
      <div className="runbuttons">
        <button type="submit" className="primary" disabled={reason !== null} aria-describedby={reason === null ? undefined : reasonId}>
          {ADD_START}
        </button>
        {reason !== null && <span id={reasonId}>{reason}</span>}
      </div>
    </form>
  );
}

/** Starts Add a job again with the run's link and the posting's text as typed (the server cleans it); resolves to why it was refused, or null. */
export const addPasted = (run: Pick<Run, "focus">, text: string, start: RunState["start"]) => start("add", { posting: run.focus ?? "", text });

/**
 * For the job an Add a job run added or found: its posting address (so one found already on the list by its company and
 * title, not the link given, shows which it is before drafting), then Open the job, a link to Job matches with that job's
 * details open, and Review fit and draft, which starts that run for the job by its id (applyToMatch, as its details do)
 * through `begin`, off with `reason` (applyReason's) beside it. Hook-free, so a test can press it.
 */
export function JobButtons({ id, job, reason, start, begin }: { id: string; job: Job; reason: string | null; start: RunState["start"]; begin: (starting: () => Promise<string | null>) => void }) {
  const reasonId = `${id}-applyoff`;
  return (
    <>
      {job.url && (
        <p className="addposting">
          <ExternalLink url={job.url} />
        </p>
      )}
      <div className="runbuttons">
        <a href={jobHref(job.id)}>{OPEN_JOB}</a>
        <button type="button" className="primary" disabled={reason !== null} aria-describedby={reason === null ? undefined : reasonId} onClick={() => begin(() => applyToMatch(job, start))}>
          {RUN_TYPES.apply.name}
        </button>
        {reason !== null && <span id={reasonId}>{reason}</span>}
      </div>
    </>
  );
}

// How an ended Add a job run came out (addOutcome), in the run panel, under a heading: JobSleuth's own words; for the job
// it added or found, JobButtons; Score jobs, for a job added but not scored; or, when its page couldn't be read, a box
// for the posting's text and Add it, which starts Add a job again with the same link and that text. While a run can't
// start, Score jobs and Add it are off with the reason beside them, describing them. A refusal by the server shows under them.
// Nothing for any other run, or for one whose reply has no Result line. `focus` moves focus to the heading as it appears,
// for a run the panel watched end. Every string is React text.
export function AddResult({ run, snapshot, focus }: { run: Run; snapshot: Snapshot | null; focus: boolean }) {
  const { answer, start } = useRun();
  const [text, setText] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => {
    if (focus) headingRef.current?.focus();
    // Only as it appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const outcome = run.type === "add" ? addOutcome(run, snapshot?.jobs ?? []) : null;
  if (outcome === null) return null;
  const reason = runButtonReason(answer);
  const scoreOffId = `${id}-scoreoff`;
  const off = { disabled: reason !== null, "aria-describedby": reason === null ? undefined : scoreOffId };
  const { job } = outcome;
  const begin = (starting: () => Promise<string | null>) => {
    setRefusal(null);
    void starting().then(setRefusal);
  };
  return (
    <div className="addresult" role="group" aria-labelledby={id}>
      <h3 id={id} ref={headingRef} tabIndex={-1}>
        {outcome.heading}
      </h3>
      <p>{outcome.words}</p>
      {job && <JobButtons id={id} job={job} reason={applyReason(answer, job.url)} start={start} begin={begin} />}
      {outcome.score && (
        <div className="runbuttons">
          <ScoreButton waiting={snapshot ? waitingToScore(snapshot) : null} off={off} onScore={() => begin(() => start("rank"))} />
          {reason !== null && <span id={scoreOffId}>{reason}</span>}
        </div>
      )}
      {outcome.paste && <PasteBox id={`${id}-paste`} text={text} onTextChange={setText} reason={reason} onStart={() => begin(() => addPasted(run, text, start))} />}
      {refusal !== null && <p role="alert">{refusal}</p>}
    </div>
  );
}
