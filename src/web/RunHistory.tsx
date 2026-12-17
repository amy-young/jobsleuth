import { useEffect, useId, useState } from "react";
import { isGoing, type PastRun, type Run } from "../shared/run";
import type { HiddenJob } from "../shared/hidden";
import type { Application, Snapshot } from "../shared/snapshot";
import { draftToReview } from "./applicationText";
import { useRun } from "./RunContext";
import { RefusedSteps } from "./DisallowedSteps";
import { RememberedChanges } from "./RememberedChanges";
import { DraftResult, RunPosting } from "./DraftResult";
import { ReviewDraft } from "./ReviewDraft";
import { SummaryText } from "./SummaryText";
import { fetchHistory } from "./runClient";
import {
  ANSWER,
  byDay,
  disallowedHeading,
  disallowedSteps,
  disallowedText,
  historyEmptyText,
  historyHeading,
  REPORT_HEADING,
  runAbout,
  runName,
  runOutcome,
  runTimeText,
  TECHNICAL_DETAILS,
  WAITING_FOR_YOU,
} from "./runText";

/** What the history screen has heard: nothing yet, the runs, or why it couldn't read them. */
type History = { runs: PastRun[] | null; problem: string | null };
/** The snapshot on screen, which names an Apply run's job and holds its draft's application, and the jobs hidden from it, which name a Remember run's (runAbout). */
type Shown = { snapshot: Snapshot | null; hidden?: readonly HiddenJob[] };

// Activity: the latest runs to have ended, newest first, under the local day each started on, one row per run. A row is
// one button that opens the run's details underneath (as many open at once as the owner likes), naming the run and what
// it was about (runAbout), a chip and a few words for how it ended (runOutcome), and when it started and how long it took
// (runTimeText); beside it, at most one next step, Review draft for a draft that is one of the snapshot's applications
// (draftToReview). The details hold first what JobSleuth knows itself (the posting, the drafts, why it failed, what was
// remembered), then Claude's report, built from its Markdown (SummaryText), then a closed Technical details with the
// steps JobSleuth doesn't allow. A run going on now is the first row, with no details, since the run panel above shows
// them, and Answer when it waits for the owner. Everything saved from a run is React text; nothing is parsed as HTML.
export function RunHistoryView({ runs, problem, snapshot, hidden, live = null }: History & Shown & { live?: Run | null }) {
  const rows: (PastRun | Run)[] = live ? [live, ...(runs ?? [])] : (runs ?? []);
  const applications = snapshot?.applications ?? [];
  return (
    <section className="history">
      <p className="muted">{historyHeading}</p>
      {problem && (
        <p className="notice" role="alert">
          The run history couldn't be read. {problem}
        </p>
      )}
      {runs && rows.length === 0 && <p className="notice">{historyEmptyText}</p>}
      {byDay(rows).map(({ day, runs: dayRuns }) => (
        <section key={day} className="runday">
          <h2>{day}</h2>
          <ol className="pastruns">
            {dayRuns.map((run) => {
              const about = runAbout(run, snapshot, hidden);
              return run === live ? (
                <LiveRow key={run.id} run={live} about={about} />
              ) : (
                <PastRunRow key={run.id} run={run as PastRun} about={about} review={draftToReview(run as PastRun, applications)} />
              );
            })}
          </ol>
        </section>
      ))}
    </section>
  );
}

/** A row's three lines: the run and what it was about, how it went, and when. Inside the row's button, or plain for the live row. */
function RowLines({ run, about }: { run: PastRun | Run; about: string | null }) {
  const { chip, tone, words } = runOutcome(run);
  return (
    <>
      <span className="rowname">
        <strong>{runName(run)}</strong>
        {about !== null && <span className="focus"> {about}</span>}
      </span>
      <span className="rowresult">
        <span className={`pill ${tone}`}>{chip}</span>
        {words !== null && ` ${words}`}
      </span>
      <span className="rowtime">{runTimeText(run)}</span>
    </>
  );
}

/** A run that has ended: its row's button, opening the details under it without moving focus, then its next step beside it. */
function PastRunRow({ run, about, review }: { run: PastRun; about: string | null; review: Application | null }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const named = `${runName(run)}, ${runTimeText(run)}`;
  const steps = disallowedSteps(run.refused);
  return (
    <li className="box pastrun">
      <div className="rowhead">
        <button type="button" className="rowtoggle" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen(!open)}>
          <span className="chev" aria-hidden="true">
            ›
          </span>
          <RowLines run={run} about={about} />
        </button>
        {review && <ReviewDraft app={review} from={named} />}
      </div>
      <div className="rowdetails" id={detailsId} hidden={!open}>
        <RunPosting run={run} />
        <DraftResult run={run} />
        {run.problem && <p className="problem">{run.problem}</p>}
        <RememberedChanges run={run} />
        {run.summary && (
          <div className="summary" role="region" aria-label={`${REPORT_HEADING}: ${named}`}>
            <h3 className="reporthead">{REPORT_HEADING}</h3>
            <SummaryText text={run.summary} />
          </div>
        )}
        {steps.length > 0 && (
          <details className="technical">
            <summary>{TECHNICAL_DETAILS}</summary>
            <p>
              <strong>{disallowedHeading(steps.length)}</strong>
            </p>
            <p>{disallowedText(steps.length, run.status)}</p>
            <RefusedSteps steps={steps} focusable={false} />
          </details>
        )}
      </div>
    </li>
  );
}

/** The run going on now: its three lines, and Answer when it waits for the owner. */
function LiveRow({ run, about }: { run: Run; about: string | null }) {
  const waiting = runOutcome(run).chip === WAITING_FOR_YOU;
  return (
    <li className="box pastrun live">
      <div className="rowhead">
        <div className="rowtext">
          <RowLines run={run} about={about} />
        </div>
        {waiting && (
          <button type="button" className="secondary" aria-label={`${ANSWER}: ${runName(run)}${about !== null ? ` ${about}` : ""}`} onClick={focusRunQuestion}>
            {ANSWER}
          </button>
        )}
      </div>
    </li>
  );
}

/**
 * Answer: focus moves to what the run waits on in the run panel (RunPanel.tsx), its first control in the card of Claude's
 * question, JobSleuth's decision or a request (each an `.askcard`), or the panel itself (`.runpanel`, tabIndex -1) when
 * no card shows. It reads the panel's markup, as the panel finds its own cards by `[data-ask]`, so the panel is unchanged.
 */
function focusRunQuestion() {
  const card = document.querySelector<HTMLElement>(".runpanel .askcard");
  const control = card?.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]');
  (control ?? document.querySelector<HTMLElement>(".runpanel"))?.focus();
}

/**
 * The history as the server has it, read again each time a run this page follows ends, so it shows without a reload;
 * with the run going on now, if there is one, first.
 */
export function RunHistory({ snapshot, hidden }: Shown) {
  const { answer } = useRun();
  const run = answer?.run ?? null;
  const ended = run && !isGoing(run) ? run.id : null;
  const [history, setHistory] = useState<History>({ runs: null, problem: null });
  useEffect(() => {
    let current = true;
    fetchHistory().then(
      (runs) => current && setHistory({ runs, problem: null }),
      (err: unknown) => current && setHistory({ runs: null, problem: (err as Error).message }),
    );
    return () => {
      current = false;
    };
  }, [ended]);
  return <RunHistoryView {...history} snapshot={snapshot} hidden={hidden} live={run && isGoing(run) ? run : null} />;
}
