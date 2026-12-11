import { useEffect, useRef, useState } from "react";
import { isGoing, type Run } from "../shared/run";
import { useRun } from "./RunContext";
import { elapsedText, runName, statusText, stepText } from "./runText";

// The run panel: what is running, for how long, its latest step and Stop; then how it ended, with Claude's closing
// summary and Close. Everything Claude wrote is React text.
export function RunPanelView({
  run,
  now,
  offline = false,
  onStop,
  onDismiss,
}: {
  run: Run;
  now: Date;
  offline?: boolean;
  onStop: () => void;
  onDismiss: () => void;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const stopFocused = useRef(false);
  // Once Stop is pressed, or the run ends, the button can't hold focus any more, so the panel takes it.
  useEffect(() => {
    if (run.status === "running" || !stopFocused.current) return;
    stopFocused.current = false;
    panelRef.current?.focus();
  }, [run.status]);

  const going = isGoing(run);
  return (
    <section className="box runpanel" ref={panelRef} tabIndex={-1} aria-label="Run">
      <div className="runhead">
        <h2>{runName(run)}</h2>
        <span className="pill">{statusText(run)}</span>
        <span className="elapsed">{elapsedText(run, now)}</span>
        {going ? (
          <button
            type="button"
            className="primary"
            disabled={run.status === "stopping"}
            onClick={onStop}
            onFocus={() => {
              stopFocused.current = true;
            }}
            onBlur={() => {
              stopFocused.current = false;
            }}
          >
            {run.status === "stopping" ? "Stopping…" : "Stop"}
          </button>
        ) : (
          <button type="button" className="primary" onClick={onDismiss}>
            Close
          </button>
        )}
      </div>
      {going && <p className="step">{stepText(run)}</p>}
      {going && offline && <p>JobSleuth isn't answering.</p>}
      {run.problem && <p>{run.problem}</p>}
      {run.refused.length > 0 && (
        <ul className="refusals" aria-label="Refused">
          {run.refused.map((what, i) => (
            <li key={i}>
              <span className="pill refused">Refused</span> {what}
            </li>
          ))}
        </ul>
      )}
      {run.summary && (
        <div className="summary" role="region" aria-label="Claude's summary" tabIndex={0}>
          {run.summary}
        </div>
      )}
    </section>
  );
}

/** The panel for the run there is, if any. The time counts here, between the server's answers. */
export function RunPanel() {
  const { shown, offline, stop, dismiss } = useRun();
  const [now, setNow] = useState(() => new Date());
  const going = shown !== null && isGoing(shown);
  useEffect(() => {
    if (!going) return;
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 1_000);
    return () => clearInterval(timer);
  }, [going]);

  if (!shown) return null;
  return (
    <div className="runslot">
      <RunPanelView run={shown} now={now} offline={offline} onStop={stop} onDismiss={dismiss} />
    </div>
  );
}
