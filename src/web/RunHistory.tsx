import { useEffect, useState } from "react";
import { isGoing, type PastRun } from "../shared/run";
import { useRun } from "./RunContext";
import { DisallowedSteps } from "./DisallowedSteps";
import { DraftResult } from "./DraftResult";
import { SummaryText } from "./SummaryText";
import { fetchHistory } from "./runClient";
import { historyEmptyText, historyHeading, pastRunTimeText, runName, statusText } from "./runText";

/** What the history screen has heard: nothing yet, the runs, or why it couldn't read them. */
type History = { runs: PastRun[] | null; problem: string | null };

// The run history: the latest runs to have ended, newest first, each with its name and focus, how it ended, when and
// for how long, what a finished Apply run drafted (DraftResult), why it failed, the steps JobSleuth doesn't allow
// (DisallowedSteps, as in the run panel) and Claude's closing summary. The summary is built from its Markdown (SummaryText), as in
// the run panel; everything else saved from a run is React text. Nothing is ever parsed as HTML.
export function RunHistoryView({ runs, problem }: History) {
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
          {runs.map((run) => (
            <li key={run.id} className="box pastrun">
              <div className="runhead">
                <h3>
                  {runName(run)}
                  {run.focus !== null && <span className="focus"> “{run.focus}”</span>}
                </h3>
                <span className={run.status === "interrupted" ? "pill interrupted" : "pill"}>{statusText(run)}</span>
                <span className="elapsed">{pastRunTimeText(run)}</span>
              </div>
              <DraftResult run={run} />
              {run.problem && <p>{run.problem}</p>}
              <DisallowedSteps run={run} />
              {run.summary && (
                <div className="summary" role="region" aria-label={`Claude's summary: ${runName(run)}, ${pastRunTimeText(run)}`} tabIndex={0}>
                  <SummaryText text={run.summary} />
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** The history as the server has it, read again each time a run this page follows ends, so it shows without a reload. */
export function RunHistory() {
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
  return <RunHistoryView {...history} />;
}
