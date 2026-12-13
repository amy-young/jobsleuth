import { useId, useState } from "react";
import { MAX_FOCUS, RUN_TYPES, type RunType } from "../shared/run";
import { useRun } from "./RunContext";
import { focusHint, runButtonReason } from "./runText";

// What starts a run: an optional focus, then Find jobs, which takes it (Enter in the box does the same), then Rank.
// While they are off, the one reason is beside them and describes both; a refusal by the server shows the same way.
// Under the row, a hint the box points to says what the focus does.
export function RunControls() {
  const { answer, start } = useRun();
  const [focus, setFocus] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);
  const reasonId = useId();
  const hintId = useId();
  const reason = runButtonReason(answer);

  const run = (type: RunType) => {
    if (reason !== null) return;
    setRefusal(null);
    void start(type, RUN_TYPES[type].takes === "focus" ? { focus } : {}).then(setRefusal);
  };
  const button = (type: RunType, submit: boolean) => (
    <button
      type={submit ? "submit" : "button"}
      className="primary"
      disabled={reason !== null}
      aria-describedby={reason === null ? undefined : reasonId}
      onClick={submit ? undefined : () => run(type)}
    >
      {RUN_TYPES[type].name}
    </button>
  );

  return (
    <form
      className="runbar"
      onSubmit={(e) => {
        e.preventDefault();
        run("scrape");
      }}
    >
      <label className="focus">
        <span>Focus (optional)</span>
        <input type="text" value={focus} maxLength={MAX_FOCUS} autoComplete="off" aria-describedby={hintId} onChange={(e) => setFocus(e.target.value)} />
      </label>
      {button("scrape", true)}
      {button("rank", false)}
      {reason !== null && <span id={reasonId}>{reason}</span>}
      {reason === null && refusal !== null && <span role="alert">{refusal}</span>}
      <p className="hint" id={hintId}>
        {focusHint}
      </p>
    </form>
  );
}
