import { useEffect, useState } from "react";
import { isGoing, type PastRun } from "../shared/run";
import type { HiddenJob } from "../shared/hidden";
import type { Snapshot } from "../shared/snapshot";
import { useRun } from "./RunContext";
import { DisallowedSteps } from "./DisallowedSteps";
import { RememberedChanges } from "./RememberedChanges";
import { DraftResult, RunPosting } from "./DraftResult";
import { SummaryText } from "./SummaryText";
import { fetchHistory } from "./runClient";
import { historyEmptyText, historyHeading, pastRunTimeText, runAbout, runName, statusText } from "./runText";

/** What the history screen has heard: nothing yet, the runs, or why it couldn't read them. */
type History = { runs: PastRun[] | null; problem: string | null };
/** The snapshot on screen, which names an Apply run's job, and the jobs hidden from it, which name a Remember run's (runAbout). */
type Shown = { snapshot: Snapshot | null; hidden?: readonly HiddenJob[] };

// The run history: the latest runs to have ended, newest first, each with its name and what it was about (runAbout),
// how it ended, when and for how long, an Apply run's posting (RunPosting), what a finished Apply run drafted
// (DraftResult), why it failed, what became of a Remember run's suggestions (RememberedChanges, as in the run panel), the steps JobSleuth doesn't allow (DisallowedSteps, as in the run panel) and Claude's
// closing summary. The summary is built from its Markdown (SummaryText), as in
// the run panel; everything else saved from a run is React text. Nothing is ever parsed as HTML.
export function RunHistoryView({ runs, problem, snapshot, hidden }: History & Shown) {
  return (
    <section className="history">
      <h2>{historyHeading}</h2>
      {problem && (
        <p className="notice" role="alert">
          The run history couldn't be read. {problem}
        </p>
      )}
      {runs && runs.length === 0 && <p className="notice">{historyEmptyText}</p>}
      {runs && runs.length > 0 && (
        <ol className="pastruns">
          {runs.map((run) => {
            const about = runAbout(run, snapshot, hidden);
            return (
              <li key={run.id} className="box pastrun">
                <div className="runhead">
                  <h3>
                    {runName(run)}
                    {about !== null && <span className="focus"> {about}</span>}
                  </h3>
                  <span className={run.status === "interrupted" ? "pill interrupted" : "pill"}>{statusText(run)}</span>
                  <span className="elapsed">{pastRunTimeText(run)}</span>
                </div>
                <RunPosting run={run} />
                <DraftResult run={run} />
                {run.problem && <p>{run.problem}</p>}
                <RememberedChanges run={run} />
                <DisallowedSteps run={run} />
                {run.summary && (
                  <div className="summary" role="region" aria-label={`Claude's summary: ${runName(run)}, ${pastRunTimeText(run)}`} tabIndex={0}>
                    <SummaryText text={run.summary} />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/** The history as the server has it, read again each time a run this page follows ends, so it shows without a reload. */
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
  return <RunHistoryView {...history} snapshot={snapshot} hidden={hidden} />;
}
