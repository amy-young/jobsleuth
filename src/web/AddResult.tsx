import { useEffect, useId, useRef, useState } from "react";
import { MAX_PASTED, type Run } from "../shared/run";
import { type Snapshot, waitingToScore } from "../shared/snapshot";
import { ADD_START, addOutcome, OPEN_JOB, PASTE_HINT, PASTE_LABEL } from "./addJobText";
import { type RunState, useRun } from "./RunContext";
import { ScoreButton } from "./RunControls";
import { runButtonReason } from "./runText";
import { jobHref } from "./screens";

/**
 * The box for a posting's text, under a read that failed: its label over a textarea of at most MAX_PASTED characters,
 * the hint it points to, then Add it, which submits it (as Enter on the button does). Hook-free, so a test can render it.
 */
export function PasteBox({ id, text, onTextChange, disabled, onStart }: { id: string; text: string; onTextChange: (text: string) => void; disabled: boolean; onStart: () => void }) {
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
      <button type="submit" className="primary" disabled={disabled}>
        {ADD_START}
      </button>
    </form>
  );
}

/** Starts Add a job again with the run's link and the posting's text as typed (the server cleans it); resolves to why it was refused, or null. */
export const addPasted = (run: Pick<Run, "focus">, text: string, start: RunState["start"]) => start("add", { posting: run.focus ?? "", text });

// How an ended Add a job run came out (addOutcome), in the run panel, under a heading: JobSleuth's own words; Open the
// job, a link to Job matches with that job's details open; Score jobs, for a job added but not scored; or, when its page
// couldn't be read, a box for the posting's text and Add it, which starts Add a job again with the same link and that
// text. Nothing for any other run, or for one whose reply has no Result line. `focus` moves focus to the heading as it
// appears, for a run the panel watched end. Every string is React text.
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
  const off = { disabled: runButtonReason(answer) !== null, "aria-describedby": undefined };
  const begin = (type: "rank" | "add") => {
    setRefusal(null);
    void (type === "rank" ? start("rank") : addPasted(run, text, start)).then(setRefusal);
  };
  return (
    <div className="addresult" role="group" aria-labelledby={id}>
      <h3 id={id} ref={headingRef} tabIndex={-1}>
        {outcome.heading}
      </h3>
      <p>{outcome.words}</p>
      {outcome.job && (
        <p>
          <a href={jobHref(outcome.job.id)}>{OPEN_JOB}</a>
        </p>
      )}
      {outcome.score && (
        <div className="runbuttons">
          <ScoreButton waiting={snapshot ? waitingToScore(snapshot) : null} off={off} onScore={() => begin("rank")} />
        </div>
      )}
      {outcome.paste && <PasteBox id={`${id}-paste`} text={text} onTextChange={setText} disabled={off.disabled} onStart={() => begin("add")} />}
      {refusal !== null && <p role="alert">{refusal}</p>}
    </div>
  );
}
