import { useEffect, useId, useRef, useState } from "react";
import { MAX_FOCUS, RUN_TYPES, type RunType } from "../shared/run";
import { useRun } from "./RunContext";
import { FOCUS_LABEL, FOCUS_START, focusHint, runButtonReason } from "./runText";

/**
 * Find jobs' focus box, open under the button: the focus in its visible label, the hint it points to, and Start (Enter
 * in the box does the same; a blank focus still starts). Escape anywhere in it closes it, and onLeave hears when focus
 * moves from it to another element. Hook-free, so a test can render it open.
 */
export function FocusBox({
  id,
  hintId,
  focus,
  onFocusChange,
  onStart,
  onClose,
  onLeave,
}: {
  id: string;
  hintId: string;
  focus: string;
  onFocusChange: (focus: string) => void;
  onStart: () => void;
  onClose: () => void;
  onLeave: (to: Element) => void;
}) {
  return (
    <div
      className="focusbox"
      id={id}
      onBlur={(e) => {
        const to = e.relatedTarget;
        if (to instanceof Element && !e.currentTarget.contains(to)) onLeave(to);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onStart();
        }}
      >
        <label className="focus">
          <span>{FOCUS_LABEL}</span>
          <input
            type="text"
            value={focus}
            maxLength={MAX_FOCUS}
            autoComplete="off"
            aria-describedby={hintId}
            autoFocus
            onChange={(e) => onFocusChange(e.target.value)}
          />
        </label>
        <div className="hint" id={hintId}>
          {focusHint.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
        <button type="submit" className="primary">
          {FOCUS_START}
        </button>
      </form>
    </div>
  );
}

// What starts a run, in the header: Find jobs, which opens its focus box (FocusBox), then Rank, which starts at once.
// While they are off, the one reason is beside them and describes both, and the box closes; a refusal by the server
// shows the same way. Escape or Find jobs again closes the box and puts focus back on Find jobs. Start closes it too, but
// the run it starts turns Find jobs off at once, so focus falls to the page. Focus moving on from the box, by Tab or a
// click on another control, closes it where focus went, so the box never hides the control that has focus; moving back
// to Find jobs leaves that button's own click to decide. The focus typed stays for the next time the box opens.
export function RunControls() {
  const { answer, start } = useRun();
  const [focus, setFocus] = useState("");
  const [open, setOpen] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const findRef = useRef<HTMLButtonElement>(null);
  const reasonId = useId();
  const boxId = useId();
  const hintId = useId();
  const reason = runButtonReason(answer);

  useEffect(() => {
    if (reason !== null) setOpen(false);
  }, [reason]);

  const close = () => {
    setOpen(false);
    findRef.current?.focus();
  };
  const run = (type: RunType) => {
    if (reason !== null) return;
    setRefusal(null);
    void start(type, RUN_TYPES[type].takes === "focus" ? { focus } : {}).then(setRefusal);
  };
  const off = { disabled: reason !== null, "aria-describedby": reason === null ? undefined : reasonId };

  return (
    <div className="runbuttons">
      <button ref={findRef} type="button" className="primary" {...off} aria-expanded={open} aria-controls={open ? boxId : undefined} onClick={() => (open ? close() : setOpen(true))}>
        {RUN_TYPES.scrape.name}
      </button>
      {open && (
        <FocusBox
          id={boxId}
          hintId={hintId}
          focus={focus}
          onFocusChange={setFocus}
          onStart={() => {
            run("scrape");
            close();
          }}
          onClose={close}
          onLeave={(to) => to !== findRef.current && setOpen(false)}
        />
      )}
      <button type="button" className="secondary" {...off} onClick={() => run("rank")}>
        {RUN_TYPES.rank.name}
      </button>
      {reason !== null && <span id={reasonId}>{reason}</span>}
      {reason === null && refusal !== null && <span role="alert">{refusal}</span>}
    </div>
  );
}
