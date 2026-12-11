import { useId, useState } from "react";
import { RUN_TYPES, type RunType } from "../shared/run";
import { useRun } from "./RunContext";
import { runButtonReason } from "./runText";

// The button that starts a run. While it is off, the reason is beside it; a refusal by the server shows the same way.
export function RunButton({ type }: { type: RunType }) {
  const { answer, offline, start } = useRun();
  const [refusal, setRefusal] = useState<string | null>(null);
  const reasonId = useId();
  const reason = runButtonReason(answer, offline);

  return (
    <div className="runbar">
      <button
        type="button"
        className="primary"
        disabled={reason !== null}
        aria-describedby={reason === null ? undefined : reasonId}
        onClick={() => {
          setRefusal(null);
          void start(type).then(setRefusal);
        }}
      >
        {RUN_TYPES[type].name}
      </button>
      {reason !== null && <span id={reasonId}>{reason}</span>}
      {reason === null && refusal !== null && <span role="alert">{refusal}</span>}
    </div>
  );
}
