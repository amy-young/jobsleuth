import { type RefObject, useCallback, useEffect, useId, useRef, useState } from "react";
import { isGoing, type PastRun, type Run } from "../shared/run";
import type { HiddenJob } from "../shared/hidden";
import type { PostingCheck } from "../shared/postingCheck";
import { type Job, type PostingFinding, type Snapshot, waitingToScore } from "../shared/snapshot";
import { CheckNow, usePostingCheck } from "./PostingCheck";
import { MatchCards, type Opener } from "./MatchCards";
import { rankJobs } from "./rankJobs";
import { useRun } from "./RunContext";
import { ScoreButton } from "./RunControls";
import { runJobsHref } from "./screens";
import { checkingText } from "./uncheckedText";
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
  type NextStep,
  nextStep,
  notListedText,
  REPORT_HEADING,
  runAbout,
  runButtonReason,
  runName,
  runOutcome,
  runTimeText,
  SCORED_HEADING,
  scoredJobText,
  seeJobsText,
  TECHNICAL_DETAILS,
  WAITING_FOR_YOU,
} from "./runText";

/** What the history screen has heard: nothing yet, the runs, or why it couldn't read them. */
type History = { runs: PastRun[] | null; problem: string | null };
/** The snapshot on screen, which names an Apply run's job and holds its draft's application, and the jobs hidden from it, which name a Remember run's (runAbout). */
type Shown = { snapshot: Snapshot | null; hidden?: readonly HiddenJob[] };
/** Check them now as usePostingCheck follows it, and what opens a job's details. */
type Acts = { checks?: CheckState; onOpen?: (job: Job, from: HTMLElement) => void };
type CheckState = { check: PostingCheck | null; reason: string | null; problem: string | null; start: (jobIds: string[]) => void };
const NO_CHECK: CheckState = { check: null, reason: null, problem: null, start: () => {} };

// Activity: the latest runs to have ended, newest first, under the local day each started on, one row per run. A row is
// one button that opens the run's details underneath (as many open at once as the owner likes), naming the run and what
// it was about (runAbout), a chip and a few words for how it ended (runOutcome), and when it started and how long it took
// (runTimeText); beside it, at most one next step (nextStep): Review draft for a draft that is one of the snapshot's
// applications, Check them now (the one Job matches has) while jobs a Score jobs run scored still need the hidden-text
// check, See the N jobs it scored, which opens Job matches at them, or Score jobs (the header's button) after a Find jobs
// run found jobs to score. The details hold first what JobSleuth knows itself (the posting, the drafts, why it failed,
// what was remembered, the jobs a Score jobs run scored, each opening its details), then Claude's report, built from its
// Markdown (SummaryText), then a closed Technical details with the steps JobSleuth doesn't allow. A run going on now is
// the first row, with no details, since the run panel above shows them, and Answer when it waits for the owner.
// Everything saved from a run is React text; nothing is parsed as HTML.
export function RunHistoryView({ runs, problem, snapshot, hidden, live = null, checks = NO_CHECK, onOpen = () => {} }: History & Shown & Acts & { live?: Run | null }) {
  const rows: (PastRun | Run)[] = live ? [live, ...(runs ?? [])] : (runs ?? []);
  const applications = snapshot?.applications ?? [];
  const jobs = snapshot?.jobs ?? [];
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
                <PastRunRow
                  key={run.id}
                  run={run as PastRun}
                  about={about}
                  jobs={jobs}
                  step={nextStep(run as PastRun, jobs, applications)}
                  waiting={snapshot && waitingToScore(snapshot)}
                  checks={checks}
                  onOpen={onOpen}
                />
              );
            })}
          </ol>
        </section>
      ))}
    </section>
  );
}

/** A row's three lines: the run and what it was about, how it went, and when. Inside the row's button, or plain for the live row. */
function RowLines({ run, about, jobs = [] }: { run: PastRun | Run; about: string | null; jobs?: readonly Job[] }) {
  const { chip, tone, words } = runOutcome(run, jobs);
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
function PastRunRow({
  run,
  about,
  jobs,
  step,
  waiting,
  checks,
  onOpen,
}: {
  run: PastRun;
  about: string | null;
  /** The snapshot's visible jobs. */
  jobs: readonly Job[];
  step: NextStep;
  /** How many jobs wait to be scored (waitingToScore), or null without a snapshot. */
  waiting: number | null;
  checks: CheckState;
  onOpen: (job: Job, from: HTMLElement) => void;
}) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const named = `${runName(run)}, ${runTimeText(run)}`;
  const steps = disallowedSteps(run.refused);
  return (
    <li className="box pastrun">
      <div className="rowhead">
        <button ref={toggleRef} type="button" className="rowtoggle" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen(!open)}>
          <span className="chev" aria-hidden="true">
            ›
          </span>
          <RowLines run={run} about={about} jobs={jobs} />
        </button>
        {step?.kind === "review" && <ReviewDraft app={step.app} from={named} />}
        {step?.kind === "seeJobs" && (
          <a className="secondary" href={runJobsHref(run.id)} aria-label={`${seeJobsText(step.count)}: ${named}`}>
            {seeJobsText(step.count)}
          </a>
        )}
        {step?.kind === "checkNow" && <RowCheck jobs={step.jobs} checks={checks} toggleRef={toggleRef} />}
        {step?.kind === "score" && <RowScore waiting={waiting} />}
      </div>
      <div className="rowdetails" id={detailsId} hidden={!open}>
        <RunPosting run={run} />
        <DraftResult run={run} />
        {run.problem && <p className="problem">{run.problem}</p>}
        <RememberedChanges run={run} />
        <ScoredJobs run={run} jobs={jobs} onOpen={onOpen} />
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

/**
 * The jobs a finished Score jobs run scored, best first by their score now, each named by its score, title, company and
 * location, opening its details; then how many of them aren't shown, being gone from the snapshot or hidden since.
 */
export function ScoredJobs({ run, jobs, onOpen }: { run: PastRun; jobs: readonly Job[]; onOpen: (job: Job, from: HTMLElement) => void }) {
  if (run.changes?.kind !== "scored" || run.changes.jobs.length === 0) return null;
  const ids = new Set(run.changes.jobs);
  const listed = rankJobs(jobs.filter(({ id }) => ids.has(id)));
  const left = run.changes.jobs.length - listed.length;
  return (
    <section className="scoredjobs">
      <h3>{SCORED_HEADING}</h3>
      {listed.length > 0 && (
        <ol>
          {listed.map((job) => (
            <li key={job.id}>
              <button type="button" className="clear" aria-haspopup="dialog" onClick={(e) => onOpen(job, e.currentTarget)}>
                {scoredJobText(job)}
              </button>
            </li>
          ))}
        </ol>
      )}
      {left > 0 && <p>{notListedText(left)}</p>}
    </section>
  );
}

/**
 * Check them now on a row: the one Job matches has (CheckNow), checking the jobs nextStep gives, with its status
 * line. Once the check is done and the row's step changes, focus goes from the button to the row's own button, so it
 * never falls to the page.
 */
function RowCheck({ jobs, checks, toggleRef }: { jobs: readonly Job[]; checks: CheckState; toggleRef: RefObject<HTMLButtonElement> }) {
  const statusId = useId();
  const button = useRef<HTMLButtonElement | null>(null);
  // Stable, so React calls it with null only as the button is taken away, while it is still on the page.
  const checkRef = useCallback(
    (el: HTMLButtonElement | null) => {
      if (el === null && document.activeElement === button.current) toggleRef.current?.focus();
      button.current = el;
    },
    [toggleRef],
  );
  const { check, reason, problem, start } = checks;
  return (
    <div className="rowcheck">
      <CheckNow jobs={jobs} check={check} reason={reason} onCheck={start} checkRef={checkRef} statusId={statusId} />
      {problem !== null && <p role="alert">{problem}</p>}
      <div id={statusId} role="status">
        {check?.status === "checking" && <p>{checkingText(check.at, check.total)}</p>}
      </div>
    </div>
  );
}

/** Score jobs on a row, as in the header (ScoreButton): off, with the reason beside it, while a run can't start; a refusal shows beside it. */
function RowScore({ waiting }: { waiting: number | null }) {
  const { answer, start } = useRun();
  const [refusal, setRefusal] = useState<string | null>(null);
  const reasonId = useId();
  const reason = runButtonReason(answer);
  const off = { disabled: reason !== null, "aria-describedby": reason === null ? undefined : reasonId };
  return (
    <div className="rowcheck">
      <p className="checknow">
        <ScoreButton
          waiting={waiting}
          off={off}
          onScore={() => {
            setRefusal(null);
            void start("rank").then(setRefusal);
          }}
        />
        {reason !== null && <span id={reasonId}>{reason}</span>}
        {reason === null && refusal !== null && <span role="alert">{refusal}</span>}
      </p>
    </div>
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
export function RunHistory({ snapshot, hidden, postingChecks = [] }: Shown & { postingChecks?: readonly PostingFinding[] }) {
  const { answer } = useRun();
  const checks = usePostingCheck();
  const opener: Opener = useRef(null);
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
  return (
    <>
      <RunHistoryView {...history} snapshot={snapshot} hidden={hidden} live={run && isGoing(run) ? run : null} checks={checks} onOpen={(job, from) => opener.current?.(job, from)} />
      {snapshot && (
        <MatchCards ranked={[]} jobs={snapshot.jobs} applications={snapshot.applications} targets={snapshot.targets} today={snapshot.today} findings={postingChecks} opener={opener} />
      )}
    </>
  );
}
