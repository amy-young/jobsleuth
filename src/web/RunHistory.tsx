import { type RefObject, useCallback, useEffect, useId, useRef, useState } from "react";
import { isGoing, type PastRun, type Run, type RunType } from "../shared/run";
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
import { ChangedProfile, RememberedChanges } from "./RememberedChanges";
import { DraftResult, RunPosting } from "./DraftResult";
import { ReviewDraft } from "./ReviewDraft";
import { SummaryText } from "./SummaryText";
import { fetchHistory } from "./runClient";
import { type ActivityFilters, type Loaded, mergeFresh, NO_ACTIVITY_FILTERS, showLive, TYPE_CHOICES, withLive, withOlder } from "./activity";
import { NoMatchNotice } from "./NoMatchNotice";
import {
  activityEmptyText,
  ALL_RUNS,
  ANSWER,
  byDay,
  disallowedHeading,
  disallowedSteps,
  disallowedText,
  endText,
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
  SHOW_OLDER,
  TECHNICAL_DETAILS,
  WAITING_FOR_YOU,
} from "./runText";

/**
 * What the history screen has heard: nothing yet, or the runs loaded so far with whether there are more and the counts
 * (activity.ts's Loaded, `more`, `counts` and `lastFinished` left out before the first answer); and why it couldn't read them.
 */
type History = { runs: PastRun[] | null; problem: string | null } & Partial<Omit<Loaded, "runs">>;
/** The snapshot on screen, which names an Apply run's job and holds its draft's application, and the jobs hidden from it, which name a Remember run's (runAbout). */
type Shown = { snapshot: Snapshot | null; hidden?: readonly HiddenJob[] };
/** Check them now as usePostingCheck follows it, and what opens a job's details. */
type Acts = { checks?: CheckState; onOpen?: (job: Job, from: HTMLElement) => void };
type CheckState = { check: PostingCheck | null; reason: string | null; problem: string | null; start: (jobIds: string[]) => void };
const NO_CHECK: CheckState = { check: null, reason: null, problem: null, start: () => {} };
/** Activity's Show and Type, owned by the screen above (SnapshotScreen), so they outlive a visit elsewhere and a reload. */
type Choices = { filters?: ActivityFilters; onFiltersChange?: (next: ActivityFilters) => void };
/** Show older activity: whether the next page is being read, why it couldn't be, and what reads it. */
type Older = { loading: boolean; problem: string | null; onOlder: () => void };
const NO_OLDER: Older = { loading: false, problem: null, onOlder: () => {} };

// Activity: the runs that have ended, newest first, a page at a time, under the local day each started on, one row per
// run. Over them, Show (All or Needs attention, each with its count, as Job matches' Show row) and Type; whether a run
// needs attention is src/shared/attention.ts's, and the counts are over every saved run (the server's) and the run going
// on now. A row is one button that opens the run's details underneath (as many open at once as the owner likes), naming
// the run and what it was about (runAbout), a chip and a few words for how it ended (runOutcome), and when it started and
// how long it took (runTimeText); beside it, at most one next step (nextStep): Review draft for a draft that is one of
// the snapshot's applications, Check them now (the one Job matches has) while jobs a Score jobs run scored still need the
// hidden-text check, See the N jobs it scored, which opens Job matches at them, or Score jobs (the header's button) after
// a Find jobs run found jobs to score. The details hold first what JobSleuth knows itself (the posting, the drafts, why
// it failed, what was remembered, the jobs a Score jobs run scored, each opening its details), then Claude's report,
// built from its Markdown (SummaryText), then a closed Technical details with the steps JobSleuth doesn't allow. A run
// going on now is the first row when Show and Type let it through, with no details, since the run panel above shows
// them, and Answer when it waits for the owner. Under the rows, Show older activity while there are more, else how far
// back the history goes. Everything saved from a run is React text; nothing is parsed as HTML.
export function RunHistoryView({
  runs,
  problem,
  more = false,
  counts,
  lastFinished = {},
  filters = NO_ACTIVITY_FILTERS,
  onFiltersChange = () => {},
  older = NO_OLDER,
  snapshot,
  hidden,
  live = null,
  checks = NO_CHECK,
  onOpen = () => {},
}: History & Shown & Acts & Choices & { live?: Run | null; older?: Older }) {
  const allRef = useRef<HTMLButtonElement>(null);
  const jobs = snapshot?.jobs ?? [];
  const ctx = { lastFinished, jobs };
  const shownLive = showLive(live, filters, ctx) ? live : null;
  const rows: (PastRun | Run)[] = shownLive ? [shownLive, ...(runs ?? [])] : (runs ?? []);
  const chosen = filters.show !== NO_ACTIVITY_FILTERS.show || filters.type !== NO_ACTIVITY_FILTERS.type;
  return (
    <section className="history">
      <p className="muted">{historyHeading}</p>
      <ActivityBar filters={filters} counts={counts ? withLive(counts, live, filters, ctx) : null} onFiltersChange={onFiltersChange} allRef={allRef} />
      {problem && (
        <p className="notice" role="alert">
          The run history couldn't be read. {problem}
        </p>
      )}
      {runs && rows.length === 0 && !chosen && <p className="notice">{historyEmptyText}</p>}
      {runs && rows.length === 0 && chosen && (
        <NoMatchNotice text={activityEmptyText(filters)} label={ALL_RUNS} onClear={() => onFiltersChange(NO_ACTIVITY_FILTERS)} searchRef={allRef} />
      )}
      {byDay(rows).map(({ day, runs: dayRuns }) => (
        <section key={day} className="runday">
          <h2>{day}</h2>
          <ol className="pastruns">
            {dayRuns.map((run) => {
              const about = runAbout(run, snapshot, hidden);
              return run === shownLive ? (
                <LiveRow key={run.id} run={shownLive} about={about} />
              ) : (
                <PastRunRow
                  key={run.id}
                  run={run as PastRun}
                  about={about}
                  jobs={jobs}
                  step={nextStep(run as PastRun, snapshot)}
                  checks={checks}
                  onOpen={onOpen}
                  allRef={allRef}
                />
              );
            })}
          </ol>
        </section>
      ))}
      {runs && rows.length > 0 && more && (
        <div className="historyolder">
          <button type="button" className="secondary" disabled={older.loading} onClick={older.onOlder}>
            {SHOW_OLDER}
          </button>
          {older.problem !== null && <p role="alert">{older.problem}</p>}
        </div>
      )}
      {runs && rows.length > 0 && !more && (
        <p className="historyend" tabIndex={-1}>
          {endText(filters, rows.at(-1)!.startedAt)}
        </p>
      )}
    </section>
  );
}

/**
 * Over the rows: Show, All and Needs attention as aria-pressed buttons with their counts (as Job matches' ShowRow), once
 * they are known, and Type, Any or one run type. Hook-free.
 */
function ActivityBar({
  filters,
  counts,
  onFiltersChange,
  allRef,
}: {
  filters: ActivityFilters;
  counts: { all: number; attention: number } | null;
  onFiltersChange: (next: ActivityFilters) => void;
  allRef: RefObject<HTMLButtonElement>;
}) {
  return (
    <div className="controls">
      <label className="sort">
        <span>Type</span>
        <select value={filters.type} onChange={(e) => onFiltersChange({ ...filters, type: e.target.value as RunType | "any" })}>
          <option value="any">Any</option>
          {TYPE_CHOICES.map(({ key, label }) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className="show" role="group" aria-label="Show">
        <button ref={allRef} type="button" aria-pressed={filters.show === "all"} onClick={() => onFiltersChange({ ...filters, show: "all" })}>
          All{counts && <> <span className="count">{counts.all}</span></>}
        </button>
        <button type="button" aria-pressed={filters.show === "attention"} onClick={() => onFiltersChange({ ...filters, show: "attention" })}>
          Needs attention{counts && <> <span className="count">{counts.attention}</span></>}
        </button>
      </div>
    </div>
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
  checks,
  onOpen,
  allRef,
}: {
  run: PastRun;
  about: string | null;
  /** The snapshot's visible jobs. */
  jobs: readonly Job[];
  step: NextStep;
  checks: CheckState;
  onOpen: (job: Job, from: HTMLElement) => void;
  /** Activity's All button, where focus goes when this row leaves holding it and no row follows. */
  allRef: RefObject<HTMLButtonElement>;
}) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const row = useRef<HTMLLIElement | null>(null);
  // Stable, so React calls it with null only as the row is taken away (under Needs attention, once it needs none), while
  // it is still on the page.
  const rowRef = useCallback(
    (el: HTMLLIElement | null) => {
      if (el === null && row.current?.contains(document.activeElement)) keepFocusAfter(row.current, allRef);
      row.current = el;
    },
    [allRef],
  );
  const named = `${runName(run)}, ${runTimeText(run)}`;
  const steps = disallowedSteps(run.refused);
  return (
    <li ref={rowRef} className="box pastrun" data-run={run.id}>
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
        {step?.kind === "score" && <RowScore waiting={step.waiting} />}
      </div>
      <div className="rowdetails" id={detailsId} hidden={!open}>
        <RunPosting run={run} />
        <DraftResult run={run} />
        {run.problem && <p className="problem">{run.problem}</p>}
        <RememberedChanges run={run} />
        <ChangedProfile run={run} />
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
 * Focus for a row leaving Activity while it holds focus, so it never falls to the page: once the rows have changed, the
 * button of the first row that followed it and is still shown, else All.
 */
function keepFocusAfter(leaving: HTMLElement, allRef: RefObject<HTMLButtonElement>) {
  const following = [...document.querySelectorAll<HTMLElement>(".history [data-run]")].filter(
    (el) => leaving.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
  queueMicrotask(() => {
    const next = following.find((el) => el.isConnected)?.querySelector<HTMLElement>(".rowtoggle");
    (next ?? allRef.current)?.focus();
  });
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
function RowScore({ waiting }: { waiting: number }) {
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

/** Whether two sets of Activity's choices are the same. */
const sameChoices = (a: ActivityFilters, b: ActivityFilters) => a.show === b.show && a.type === b.type;
const IDLE: Omit<Older, "onOlder"> = { loading: false, problem: null };

/**
 * The history as the server has it, a page at a time under the owner's choices. A change of choice reads the first page
 * afresh; a run this page follows ending, or the snapshot changing, reads it again and lays it over the rows loaded
 * (mergeFresh), so older rows stay and open rows stay open. Show older activity adds the next page, then moves focus to
 * its first row, or to the line saying that is everything. The run going on now, if there is one, is first.
 */
export function RunHistory({
  snapshot,
  hidden,
  postingChecks = [],
  filters = NO_ACTIVITY_FILTERS,
  onFiltersChange = () => {},
}: Shown & Choices & { postingChecks?: readonly PostingFinding[] }) {
  const { answer } = useRun();
  const checks = usePostingCheck();
  const opener: Opener = useRef(null);
  const run = answer?.run ?? null;
  const ended = run && !isGoing(run) ? run.id : null;
  const { show, type } = filters;
  // The rows loaded, with the choices they were read under, so a late answer for other choices is never shown.
  const [history, setHistory] = useState<{ for: ActivityFilters; loaded: Loaded } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [older, setOlder] = useState(IDLE);
  const [focusAfter, setFocusAfter] = useState<{ id: string | null } | null>(null);
  useEffect(() => {
    let current = true;
    const chosen = { show, type };
    fetchHistory(chosen).then(
      (fresh) => {
        if (!current) return;
        setProblem(null);
        setHistory((prev) =>
          prev && sameChoices(prev.for, chosen) ? { for: chosen, loaded: mergeFresh(prev.loaded, fresh, chosen, snapshot?.jobs ?? []) } : { for: chosen, loaded: fresh },
        );
      },
      (err: unknown) => current && setProblem((err as Error).message),
    );
    return () => {
      current = false;
    };
  }, [show, type, ended, snapshot]);
  useEffect(() => {
    if (focusAfter === null) return;
    const row = focusAfter.id === null ? null : document.querySelector<HTMLElement>(`.history [data-run="${CSS.escape(focusAfter.id)}"] .rowtoggle`);
    (row ?? document.querySelector<HTMLElement>(".history .historyend"))?.focus();
    setFocusAfter(null);
  }, [focusAfter]);
  const loaded = history && sameChoices(history.for, filters) ? history.loaded : null;
  const onOlder = () => {
    const last = loaded?.runs.at(-1);
    if (!last || older.loading) return;
    const chosen = { show, type };
    setOlder({ loading: true, problem: null });
    fetchHistory({ ...chosen, before: last.id }).then(
      (page) => {
        setOlder(IDLE);
        setHistory((prev) => (prev && sameChoices(prev.for, chosen) ? { for: chosen, loaded: withOlder(prev.loaded, page) } : prev));
        setFocusAfter({ id: page.runs[0]?.id ?? null });
      },
      (err: unknown) => setOlder({ loading: false, problem: (err as Error).message }),
    );
  };
  const choose = (next: ActivityFilters) => {
    setOlder(IDLE);
    onFiltersChange(next);
  };
  return (
    <>
      <RunHistoryView
        {...(loaded ?? { runs: null })}
        problem={problem}
        filters={filters}
        onFiltersChange={choose}
        older={{ ...older, onOlder }}
        snapshot={snapshot}
        hidden={hidden}
        live={run && isGoing(run) ? run : null}
        checks={checks}
        onOpen={(job, from) => opener.current?.(job, from)}
      />
      {snapshot && (
        <MatchCards ranked={[]} jobs={snapshot.jobs} applications={snapshot.applications} targets={snapshot.targets} today={snapshot.today} waiting={waitingToScore(snapshot)} findings={postingChecks} opener={opener} />
      )}
    </>
  );
}
