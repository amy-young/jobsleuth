import { useEffect, useId, useRef, useState } from "react";
import { type Ask, isGoing, type Run } from "../shared/run";
import { useRun } from "./RunContext";
import { answerLabel, askHeading, elapsedText, reasonText, refreshText, runName, statusText, stepText } from "./runText";
import { SummaryText } from "./SummaryText";

type Reply = (id: string, allow: boolean) => Promise<string | null>;

/** A card's Allow and Deny, each sending its own answer for this card. */
export function AskButtons({ ask, sending, onAnswer }: { ask: Ask; sending: boolean; onAnswer: (id: string, allow: boolean) => void }) {
  return (
    <div className="askbuttons">
      <button type="button" className="primary" disabled={sending} aria-label={answerLabel(ask, true)} onClick={() => onAnswer(ask.id, true)}>
        Allow
      </button>
      <button type="button" className="deny" disabled={sending} aria-label={answerLabel(ask, false)} onClick={() => onAnswer(ask.id, false)}>
        Deny
      </button>
    </div>
  );
}

/**
 * A request waiting for the owner: what it is, the exact text, and Allow and Deny. It never takes focus when it
 * appears; once answered, `onAnswered` moves focus on.
 */
function AskCard({ ask, onReply, onAnswered }: { ask: Ask; onReply: Reply; onAnswered: (id: string) => void }) {
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const headingId = useId();
  const answer = async (id: string, allow: boolean) => {
    setSending(true);
    setProblem(null);
    const refused = await onReply(id, allow);
    setSending(false);
    if (refused) setProblem(refused);
    else onAnswered(id);
  };
  return (
    <div className="askcard" role="group" aria-labelledby={headingId} data-ask={ask.id}>
      <h3 id={headingId}>{askHeading(ask)}</h3>
      <pre tabIndex={0} aria-label={askHeading(ask)}>
        {ask.what}
      </pre>
      <AskButtons ask={ask} sending={sending} onAnswer={(id, allow) => void answer(id, allow)} />
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}

// The run panel: what is running (with its focus), for how long, what is waiting for the owner, its latest step and
// Stop; then how it ended, with what was refused and why, Claude's closing summary, what became of the snapshot and
// Close. Everything Claude wrote, and the focus, is React text; the summary's Markdown is built into elements
// (SummaryText), never parsed as HTML.
export function RunPanelView({
  run,
  now,
  onStop,
  onReply,
  onDismiss,
}: {
  run: Run;
  now: Date;
  onStop: () => void;
  onReply: Reply;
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

  // After an answer, focus goes to the next card waiting, or to the panel when none is left.
  const answered = (id: string) => {
    const next = [...(panelRef.current?.querySelectorAll<HTMLElement>("[data-ask]") ?? [])].find((card) => card.dataset.ask !== id);
    (next?.querySelector<HTMLElement>("button") ?? panelRef.current)?.focus();
  };

  const going = isGoing(run);
  return (
    <section className="box runpanel" ref={panelRef} tabIndex={-1} aria-label="Run">
      <div className="runhead">
        <h2>
          {runName(run)}
          {run.focus !== null && <span className="focus"> “{run.focus}”</span>}
        </h2>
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
      {run.status === "running" && run.asks.map((ask) => <AskCard key={ask.id} ask={ask} onReply={onReply} onAnswered={answered} />)}
      {going && <p className="step">{stepText(run)}</p>}
      {run.problem && <p>{run.problem}</p>}
      {run.refused.length > 0 && (
        <ul className="refusals" aria-label="Refused" tabIndex={0}>
          {run.refused.map(({ what, reason }, i) => (
            <li key={i}>
              <span className="pill refused">{reasonText(reason)}</span> {what}
            </li>
          ))}
        </ul>
      )}
      {run.summary && (
        <div className="summary" role="region" aria-label="Claude's summary" tabIndex={0}>
          <SummaryText text={run.summary} />
        </div>
      )}
      {!going && refreshText(run.refresh) && <p className="refreshed">{refreshText(run.refresh)}</p>}
    </section>
  );
}

/** The panel for the run there is, if any. The time counts here, between the server's answers. */
export function RunPanel() {
  const { shown, stop, reply, dismiss } = useRun();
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
      <RunPanelView run={shown} now={now} onStop={stop} onReply={reply} onDismiss={dismiss} />
    </div>
  );
}
