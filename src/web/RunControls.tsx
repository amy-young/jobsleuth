import { type FocusEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { type JobType, MAX_FOCUS, RUN_TYPES, type RunType } from "../shared/run";
import { type RunState, useRun } from "./RunContext";
import { MAX_POSTING, postingLink } from "../shared/safeLink";
import { fetchJobTypes, type RunStart } from "./runClient";
import { ADD_LABEL, ADD_START } from "./addJobText";
import {
  chosenFocus,
  chosenKey,
  FOCUS_LABEL,
  FOCUS_OWN_INPUT,
  FOCUS_START,
  type FocusChoice,
  focusChoices,
  focusHint,
  focusHintWithTypes,
  runButtonReason,
  scoreButton,
} from "./runText";

/**
 * What a box open under a run button does with the keyboard and focus: Escape anywhere in it closes it, and onLeave
 * hears when focus moves from it to another element.
 */
const boxHandlers = (onClose: () => void, onLeave: (to: Element) => void) => ({
  onBlur: (e: FocusEvent<HTMLDivElement>) => {
    const to = e.relatedTarget;
    if (to instanceof Element && !e.currentTarget.contains(to)) onLeave(to);
  },
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    onClose();
  },
});

/**
 * Find jobs' focus box, open under the button. With the owner's job types (`choices`, from focusChoices), the question
 * is the legend of one radio choice, the default checked to begin with and focused; Something else adds a text box, and
 * `problem` says why it didn't start. With none, it is the question as the label of a text box. Then the hint it points
 * to, and Start (Enter does the same). Escape anywhere in it closes it, and onLeave hears when focus moves from it to
 * another element. Hook-free, so a test can render it open.
 */
export function FocusBox({
  id,
  hintId,
  choices,
  choice,
  onChoiceChange,
  typed,
  onTypedChange,
  problem,
  onStart,
  onClose,
  onLeave,
}: {
  id: string;
  hintId: string;
  choices: readonly FocusChoice[];
  /** The key of the choice in effect (chosenKey's). */
  choice: string | undefined;
  onChoiceChange: (key: string) => void;
  typed: string;
  onTypedChange: (typed: string) => void;
  problem: string | null;
  onStart: () => void;
  onClose: () => void;
  onLeave: (to: Element) => void;
}) {
  const problemId = `${id}-problem`;
  const textBox = (more: { "aria-label"?: string; "aria-describedby": string; autoFocus?: boolean }) => (
    <input type="text" value={typed} maxLength={MAX_FOCUS} autoComplete="off" {...more} onChange={(e) => onTypedChange(e.target.value)} />
  );
  const hint = choices.length === 0 ? focusHint : focusHintWithTypes;
  return (
    <div className="focusbox" id={id} {...boxHandlers(onClose, onLeave)}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onStart();
        }}
      >
        {choices.length === 0 ? (
          <label className="focus">
            <span>{FOCUS_LABEL}</span>
            {textBox({ "aria-describedby": hintId, autoFocus: true })}
          </label>
        ) : (
          <fieldset className="choices" aria-describedby={hintId}>
            <legend>{FOCUS_LABEL}</legend>
            {choices.map(({ key, label, names }) => (
              <label className="choice" key={key}>
                <input type="radio" name={id} value={key} checked={key === choice} autoFocus={key === choice} onChange={() => onChoiceChange(key)} />
                <span>{label}</span>
                {names && (
                  <span className="names">
                    {names.map((name, i) => (
                      <span key={i}>{name}</span>
                    ))}
                  </span>
                )}
              </label>
            ))}
            {choice === "own" && textBox({ "aria-label": FOCUS_OWN_INPUT, "aria-describedby": problem === null ? hintId : `${hintId} ${problemId}` })}
            {problem !== null && (
              <p role="alert" id={problemId}>
                {problem}
              </p>
            )}
          </fieldset>
        )}
        <div className="hint" id={hintId}>
          {hint.map((paragraph) => (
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

/**
 * Starts Add a job with a pasted link, once postingLink takes it (the server checks it again); resolves to why the link
 * isn't one, or why the server refused the run, or null once it started.
 */
export async function addLink(link: string, start: RunState["start"]): Promise<string | null> {
  const posting = postingLink(link);
  return "problem" in posting ? posting.problem : start("add", { posting: posting.url });
}

/**
 * Add a job's box, open under its button: the posting link as the label of a text box, focused, `problem` (postingLink's)
 * as an alert it points to, and Add it (Enter does the same). Escape and leaving it as FocusBox. Hook-free, so a test
 * can render it open.
 */
export function AddJobBox({
  id,
  link,
  onLinkChange,
  problem,
  onStart,
  onClose,
  onLeave,
}: {
  id: string;
  link: string;
  onLinkChange: (link: string) => void;
  problem: string | null;
  onStart: () => void;
  onClose: () => void;
  onLeave: (to: Element) => void;
}) {
  const problemId = `${id}-problem`;
  return (
    <div className="focusbox" id={id} {...boxHandlers(onClose, onLeave)}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onStart();
        }}
      >
        <label className="focus">
          <span>{ADD_LABEL}</span>
          <input
            type="text"
            inputMode="url"
            value={link}
            maxLength={MAX_POSTING}
            autoComplete="off"
            spellCheck={false}
            autoFocus
            aria-describedby={problem === null ? undefined : problemId}
            aria-invalid={problem !== null || undefined}
            onChange={(e) => onLinkChange(e.target.value)}
          />
        </label>
        {problem !== null && (
          <p role="alert" id={problemId}>
            {problem}
          </p>
        )}
        <button type="submit" className="primary">
          {ADD_START}
        </button>
      </form>
    </div>
  );
}

/**
 * Score jobs, saying what one click scores, by how many jobs wait to be scored (`waiting`, waitingToScore's, or null
 * without a usable snapshot), with how many wait beside it when more wait than one run scores (scoreButton's words; its
 * name says the same, so the text beside it is hidden from screen readers). `off` says whether it is off, and what
 * describes why. The header and Activity both use it. Hook-free.
 */
export function ScoreButton({ waiting, off, onScore }: { waiting: number | null; off: { disabled: boolean; "aria-describedby": string | undefined }; onScore: () => void }) {
  const score = scoreButton(waiting);
  return (
    <>
      <button type="button" className="secondary" {...off} aria-label={score.label} onClick={onScore}>
        {score.text}
      </button>
      {score.beside !== null && <span aria-hidden="true">{score.beside}</span>}
    </>
  );
}

// What starts a run, in the header: Find jobs, which opens its focus box (FocusBox), Add a job, which opens its link
// box (AddJobBox), then Score jobs, which starts at once (ScoreButton). One box is open at a time. While they are off,
// the one reason is beside them and describes them all, and the box closes; a refusal by the server shows the same way.
// Find jobs reads the owner's job types each time it opens the box, and opens it once they are read (with none if they
// can't be). Escape or the box's button again closes the box and puts focus back on that button. Start (or Add it)
// closes it too, but the run it starts turns the buttons off at once, so focus falls to the page; Something else left
// blank, or a link postingLink or the server refuses, keeps it open and says why in the box. Focus moving on from the
// box, by Tab or a click on another control, closes it where focus went, so the box never hides the control that has
// focus; moving back to the box's own button leaves that button's click to decide. The choice, while still offered, and
// the text typed or pasted stay for the next time a box opens.
export function RunControls({ waiting }: { waiting: number | null }) {
  const { answer, start } = useRun();
  const [types, setTypes] = useState<JobType[]>([]);
  // No choice yet: chosenKey falls back to focusChoices' default, its first choice.
  const [choice, setChoice] = useState("");
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const [linkProblem, setLinkProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<"find" | "add" | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const findRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const opening = useRef(false);
  const reasonId = useId();
  const boxId = useId();
  const focusHintId = useId();
  const reason = runButtonReason(answer);
  const choices = focusChoices(types);

  useEffect(() => {
    if (reason !== null) setOpen(null);
  }, [reason]);

  const openFind = () => {
    if (opening.current) return;
    opening.current = true;
    void fetchJobTypes()
      .catch(() => [])
      .then((read) => {
        opening.current = false;
        setTypes(read);
        setProblem(null);
        setOpen("find");
      });
  };
  const close = () => {
    (open === "add" ? addRef : findRef).current?.focus();
    setOpen(null);
  };
  const run = (type: RunType, what: RunStart = {}) => {
    if (reason !== null) return;
    setRefusal(null);
    void start(type, what).then(setRefusal);
  };
  const off = { disabled: reason !== null, "aria-describedby": reason === null ? undefined : reasonId };
  const expands = (box: "find" | "add") => ({ "aria-expanded": open === box, "aria-controls": open === box ? boxId : undefined });
  const leave = (button: HTMLButtonElement | null) => (to: Element) => to !== button && setOpen(null);

  return (
    <div className="runbuttons">
      <button ref={findRef} type="button" className="primary" {...off} {...expands("find")} onClick={() => (open === "find" ? close() : openFind())}>
        {RUN_TYPES.scrape.name}
      </button>
      {open === "find" && (
        <FocusBox
          id={boxId}
          hintId={focusHintId}
          choices={choices}
          choice={chosenKey(choices, choice)}
          onChoiceChange={(key) => {
            setChoice(key);
            setProblem(null);
          }}
          typed={typed}
          onTypedChange={(text) => {
            setTyped(text);
            setProblem(null);
          }}
          problem={problem}
          onStart={() => {
            const chosen = chosenFocus(choices, choice, typed);
            if ("problem" in chosen) return setProblem(chosen.problem);
            run("scrape", chosen);
            close();
          }}
          onClose={close}
          onLeave={leave(findRef.current)}
        />
      )}
      <button
        ref={addRef}
        type="button"
        className="secondary"
        {...off}
        {...expands("add")}
        onClick={() => {
          if (open === "add") return close();
          setLinkProblem(null);
          setOpen("add");
        }}
      >
        {RUN_TYPES.add.name}
      </button>
      {open === "add" && (
        <AddJobBox
          id={boxId}
          link={link}
          onLinkChange={(text) => {
            setLink(text);
            setLinkProblem(null);
          }}
          problem={linkProblem}
          onStart={() => void addLink(link, start).then((problem) => (problem === null ? close() : setLinkProblem(problem)))}
          onClose={close}
          onLeave={leave(addRef.current)}
        />
      )}
      <ScoreButton waiting={waiting} off={off} onScore={() => run("rank")} />
      {reason !== null && <span id={reasonId}>{reason}</span>}
      {reason === null && refusal !== null && <span role="alert">{refusal}</span>}
    </div>
  );
}
