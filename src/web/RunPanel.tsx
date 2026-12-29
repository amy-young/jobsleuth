import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { type Ask, DECISIONS, type DecisionKind, isGoing, MAX_ANSWER, type ProfileChange, type Question, type Run, visible } from "../shared/run";
import type { HiddenJob } from "../shared/hidden";
import type { Snapshot } from "../shared/snapshot";
import { useRun } from "./RunContext";
import {
  answerLabel,
  answerText,
  askHeading,
  decisionHeading,
  elapsedText,
  ownAnswerLabel,
  pick,
  PROPOSAL_TEXT,
  questionHeading,
  refreshText,
  RULE_TEXT,
  RULE_WORDS,
  ruleLines,
  runAbout,
  runName,
  sendAnswerText,
  suggestionLabel,
  statusText,
  stepText,
  uncheckedNews,
} from "./runText";
import { DisallowedSteps } from "./DisallowedSteps";
import { ChangedProfile, RememberedChanges } from "./RememberedChanges";
import { AddResult } from "./AddResult";
import { DraftResult, RunPosting } from "./DraftResult";
import { SummaryText } from "./SummaryText";
import { UncheckedPostings } from "./UncheckedPostings";

/** Whether focus sits on a control that has just been turned off, so it is about to be lost to the page. */
export const lostFocus = (active: Element | null) => active !== null && "disabled" in active && active.disabled === true;
/** Before the browser paints, so focus can be moved before it is dropped; a plain effect where there is no page (tests). */
const useBeforePaint = typeof document === "undefined" ? useEffect : useLayoutEffect;

type Reply = (id: string, allow: boolean) => Promise<string | null>;
type SendAnswers = (id: string, answers: string[]) => Promise<string | null>;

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

/** The list with one entry changed. */
const changed = <T,>(list: T[], at: number, value: T) => list.map((old, i) => (i === at ? value : old));

/**
 * Claude's question, which the run waits for: each of its questions as text, with its short label, its choices as
 * buttons (each described by its own words) and a box for an answer of the owner's own; then one button that sends an
 * answer to each. Typing replaces the choices for that question, and choosing clears what was typed. Like a card, it
 * never takes focus when it appears; once answered, `onAnswered` moves focus on.
 */
function QuestionCard({ question, onSend, onAnswered }: { question: Question; onSend: SendAnswers; onAnswered: () => void }) {
  const [picked, setPicked] = useState<string[][]>(() => question.items.map(() => []));
  const [typed, setTyped] = useState<string[]>(() => question.items.map(() => ""));
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const answers = question.items.map((_, i) => answerText(picked[i]!, typed[i]!));
  const send = async () => {
    setSending(true);
    setProblem(null);
    const refused = await onSend(question.id, answers);
    setSending(false);
    if (refused) setProblem(refused);
    else onAnswered();
  };
  return (
    <div className="askcard questioncard" role="group" aria-labelledby={`${id}h`}>
      <h3 id={`${id}h`}>{questionHeading}</h3>
      {question.items.map((item, i) => (
        <div className="questionitem" key={i}>
          {item.header !== null && <span className="pill">{item.header}</span>}
          <p id={`${id}q${i}`}>{item.question}</p>
          {item.options.length > 0 && (
            <ul className="choices" aria-labelledby={`${id}q${i}`}>
              {item.options.map((option, j) => (
                <li key={j}>
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={picked[i]!.includes(option.label)}
                    aria-describedby={option.description === null ? undefined : `${id}d${i}-${j}`}
                    disabled={sending}
                    onClick={() => {
                      setPicked(changed(picked, i, pick(item, picked[i]!, option.label)));
                      setTyped(changed(typed, i, ""));
                    }}
                  >
                    {option.label}
                  </button>
                  {option.description !== null && <span id={`${id}d${i}-${j}`}>{option.description}</span>}
                </li>
              ))}
            </ul>
          )}
          <label className="ownanswer">
            <span>{ownAnswerLabel}</span>
            <input
              type="text"
              value={typed[i]}
              maxLength={MAX_ANSWER}
              autoComplete="off"
              aria-describedby={`${id}q${i}`}
              disabled={sending}
              onChange={(e) => {
                setTyped(changed(typed, i, e.target.value));
                setPicked(changed(picked, i, []));
              }}
            />
          </label>
        </div>
      ))}
      <div className="askbuttons">
        <button type="button" className="primary" disabled={sending || !answers.every(Boolean)} onClick={() => void send()}>
          {sendAnswerText(question.items)}
        </button>
      </div>
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}

/**
 * A proposed profile change: the file, then the text it replaces and that text with the addition, each whole and as
 * text, with hidden characters written out, in a region a keyboard can scroll.
 */
function ProposalText({ proposal }: { proposal: ProfileChange }) {
  const id = useId();
  return (
    <>
      <p className="proposalfile">
        {PROPOSAL_TEXT.file}: <code>{proposal.file}</code>
      </p>
      {(["old", "new"] as const).map((part) => (
        <div key={part}>
          <h4 id={`${id}${part}`}>{PROPOSAL_TEXT[part]}</h4>
          <div className="summary decisiontext" role="region" aria-labelledby={`${id}${part}`} tabIndex={0}>
            <p className="plain">{visible(proposal[part])}</p>
          </div>
        </div>
      ))}
    </>
  );
}

/**
 * A Remember run's suggested change, in plain words under its place's question (the card's heading): what the lines it
 * adds will do, and what it takes out, when anything, each line as text; then the exact text, ProposalText's, in a
 * closed disclosure.
 */
function RuleSuggestion({ proposal }: { proposal: ProfileChange }) {
  const { adds, takesOut } = ruleLines(proposal);
  const lines = (heading: string, list: string[]) => (
    <>
      <p>{heading}</p>
      <ul className="rulelines">
        {list.map((line, i) => (
          <li key={i}>{visible(line)}</li>
        ))}
      </ul>
    </>
  );
  return (
    <div className="rulesuggestion">
      {adds.length > 0 && lines(RULE_WORDS[proposal.place!].will, adds)}
      {takesOut.length > 0 && lines(RULE_TEXT.takesOut, takesOut)}
      {adds.length === 0 && takesOut.length === 0 && <p>{RULE_TEXT.noLines}</p>}
      <details>
        <summary>{RULE_TEXT.exact}</summary>
        <ProposalText proposal={proposal} />
      </details>
    </div>
  );
}

/**
 * One of JobSleuth's decisions: what Claude found, whole, in a region a keyboard can scroll (the fit check's Markdown
 * built into elements by SummaryText, the posting warning as plain text, a profile change by ProposalText, a rule
 * change by RuleSuggestion under its place's question, after which suggestion of the run it is), then JobSleuth's two
 * choices, going on first. No answer of the owner's own: JobSleuth acts on the choice itself. Like a card, it never
 * takes focus when it appears; once answered, `onAnswered` moves focus on.
 */
function DecisionCard({
  question,
  decision,
  number,
  onSend,
  onAnswered,
}: {
  question: Question;
  decision: DecisionKind;
  /** A rule change's number in its run (the run's suggestions, the waiting one last). */
  number: number;
  onSend: SendAnswers;
  onAnswered: () => void;
}) {
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const { go, decline } = DECISIONS[decision];
  const text = question.items[0]!.question;
  const choose = async (label: string) => {
    setSending(true);
    setProblem(null);
    const refused = await onSend(question.id, [label]);
    setSending(false);
    if (refused) setProblem(refused);
    else onAnswered();
  };
  return (
    <div className="askcard decisioncard" role="group" aria-labelledby={decision === "rule" ? `${id}n ${id}` : id}>
      {decision === "rule" && (
        <p className="suggestionnumber" id={`${id}n`}>
          {suggestionLabel(number)}
        </p>
      )}
      <h3 id={id}>{decisionHeading(decision, question)}</h3>
      {question.proposal && decision === "rule" ? (
        <RuleSuggestion proposal={question.proposal} />
      ) : question.proposal ? (
        <ProposalText proposal={question.proposal} />
      ) : (
        <div className="summary decisiontext" role="region" aria-labelledby={id} tabIndex={0}>
          {decision === "draft" ? <SummaryText text={text} /> : <p className="plain">{text}</p>}
        </div>
      )}
      <div className="askbuttons">
        <button type="button" className="primary" disabled={sending} onClick={() => void choose(go)}>
          {go}
        </button>
        <button type="button" className="deny" disabled={sending} onClick={() => void choose(decline)}>
          {decline}
        </button>
      </div>
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}

// The run panel: what is running (with what it is about, runAbout's, and an Apply run's posting), for how long, what is
// waiting for the owner, its latest step and Stop; or Claude's question (or one of JobSleuth's decisions) and End run, while the run waits for an answer; then how it ended: what
// a finished Apply run drafted (DraftResult), what an Add a job run came to (AddResult), what became of a Remember run's suggestions (RememberedChanges) and of a My profile change (ChangedProfile), the quiet block of steps JobSleuth doesn't allow (DisallowedSteps, only once it has
// ended), Claude's closing summary, what became of the snapshot, how many postings a finished Score jobs run's snapshot still needs the
// hidden-text check on (UncheckedPostings, through uncheckedNews) and Close. Everything Claude wrote, the focus and what the
// owner types are React text; the summary's Markdown is built into elements (SummaryText), never parsed as HTML.
export function RunPanelView({
  run,
  snapshot,
  hidden = [],
  now,
  onStop,
  onReply,
  onAnswerQuestion,
  onDismiss,
}: {
  run: Run;
  /** The snapshot on screen, which names an Apply run's job (runAbout); null while there is none. */
  snapshot: Snapshot | null;
  /** The jobs hidden from it, which name a Remember run's job (runAbout). */
  hidden?: readonly HiddenJob[];
  now: Date;
  /** Resolves to why the run couldn't be stopped or ended, or null. */
  onStop: () => Promise<string | null>;
  onReply: Reply;
  onAnswerQuestion: SendAnswers;
  onDismiss: () => void;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const stopFocused = useRef(false);
  const [stopProblem, setStopProblem] = useState<string | null>(null);
  const stoppable = run.status === "running" || run.status === "waiting";
  // Once Stop or End run is pressed, or the run ends, the button can't hold focus any more, so the panel takes it.
  useEffect(() => {
    if (stoppable || !stopFocused.current) return;
    stopFocused.current = false;
    panelRef.current?.focus();
  }, [stoppable]);
  // A run that has just started turns off the button that started it, such as Ask Claude what to remember. While that
  // button still has focus (before the browser drops it to the page), the panel takes it.
  useBeforePaint(() => {
    if (lostFocus(document.activeElement)) panelRef.current?.focus();
  }, [run.id]);

  // After an answer, focus goes to the next card waiting, or to the panel when none is left.
  const answered = (id: string) => {
    const next = [...(panelRef.current?.querySelectorAll<HTMLElement>("[data-ask]") ?? [])].find((card) => card.dataset.ask !== id);
    (next?.querySelector<HTMLElement>("button") ?? panelRef.current)?.focus();
  };

  const going = isGoing(run);
  // The run this panel saw going, so the result of an Add a job run takes focus as it ends, but not on a later visit.
  const watched = useRef<string | null>(null);
  if (going) watched.current = run.id;
  const about = runAbout(run, snapshot, hidden);
  return (
    <section className="box runpanel" ref={panelRef} tabIndex={-1} aria-label="Run">
      <div className="runhead">
        <h2>
          {runName(run)}
          {about !== null && <span className="focus"> {about}</span>}
        </h2>
        <span className="pill">{statusText(run)}</span>
        <span className="elapsed">{elapsedText(run, now)}</span>
        {going ? (
          <button
            type="button"
            className="primary"
            disabled={run.status === "stopping"}
            onClick={() => void onStop().then(setStopProblem)}
            onFocus={() => {
              stopFocused.current = true;
            }}
            onBlur={() => {
              stopFocused.current = false;
            }}
          >
            {run.status === "stopping" ? "Stopping…" : run.status === "waiting" ? "End run" : "Stop"}
          </button>
        ) : (
          <button type="button" className="primary" onClick={onDismiss}>
            Close
          </button>
        )}
      </div>
      <RunPosting run={run} />
      {going && stopProblem && <p role="alert">{stopProblem}</p>}
      {!going && <DraftResult run={run} />}
      {!going && <AddResult key={run.id} run={run} snapshot={snapshot} focus={watched.current === run.id} />}
      {run.status === "running" && run.asks.map((ask) => <AskCard key={ask.id} ask={ask} onReply={onReply} onAnswered={answered} />)}
      {run.status === "waiting" && run.question?.decision && (
        <DecisionCard
          key={run.question.id}
          question={run.question}
          decision={run.question.decision}
          number={run.suggestions.length}
          onSend={onAnswerQuestion}
          onAnswered={() => panelRef.current?.focus()}
        />
      )}
      {run.status === "waiting" && run.question && !run.question.decision && (
        <QuestionCard key={run.question.id} question={run.question} onSend={onAnswerQuestion} onAnswered={() => panelRef.current?.focus()} />
      )}
      {going && run.status !== "waiting" && <p className="step">{stepText(run)}</p>}
      {run.problem && <p>{run.problem}</p>}
      {!going && <RememberedChanges run={run} />}
      {!going && <ChangedProfile run={run} />}
      {!going && <DisallowedSteps run={run} />}
      {run.summary && (
        <div className="summary" role="region" aria-label="Claude's summary" tabIndex={0}>
          <SummaryText text={run.summary} />
        </div>
      )}
      {!going && refreshText(run.refresh) && <p className="refreshed">{refreshText(run.refresh)}</p>}
      <UncheckedPostings count={uncheckedNews(run)} />
    </section>
  );
}

/** The panel for the run there is, if any, beside the snapshot on screen. The time counts here, between the server's answers. */
export function RunPanel({ snapshot, hidden }: { snapshot: Snapshot | null; hidden?: readonly HiddenJob[] }) {
  const { shown, stop, reply, answerQuestion, dismiss } = useRun();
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
      <RunPanelView run={shown} snapshot={snapshot} hidden={hidden} now={now} onStop={stop} onReply={reply} onAnswerQuestion={answerQuestion} onDismiss={dismiss} />
    </div>
  );
}
