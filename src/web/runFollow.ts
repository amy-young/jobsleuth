import { isGoing, type PostingCheck, type Run, type RunAnswer } from "../shared/run";

// What the page knows of the run from what the server has answered, and what it makes of the server not answering.
// Closing JobSleuth stops its run, and a run it no longer knows ended when it closed, so a run is never left looking
// as if it were going. A run waiting at a question is the exception: it outlasts JobSleuth closing, so it still shows
// as waiting while JobSleuth is closed, and JobSleuth serves it again when it starts.

export interface Followed {
  /** The last answer, with the run this page was following when a restarted server has forgotten it. Null before any. */
  answer: RunAnswer | null;
  /** When that was. */
  heardAt: string;
  /** How many times in a row the server has not answered since. */
  misses: number;
}

export const NOTHING_HEARD: Followed = { answer: null, heardAt: "", misses: 0 };

/** One miss can be a hiccup, or the moment a development server takes to restart; this many means JobSleuth has closed. */
const MISSES_MEAN_CLOSED = 3;

/** The run as it ends when JobSleuth closes, at the time it was last heard of. One that had ended already stays as it was. */
function cutOff(run: Run, heardAt: string, problem: string): Run {
  return isGoing(run) ? { ...run, status: "stopped", endedAt: heardAt, problem, asks: [] } : run;
}

/** What is known once the server has given this answer. It forgets a run only by restarting, so then the page keeps it. */
export function heard(before: Followed, next: RunAnswer, now: Date): Followed {
  const known = before.answer?.run;
  const run = next.run ?? (known ? cutOff(known, before.heardAt, "JobSleuth closed, which stopped the run.") : null);
  return { answer: { ...next, run }, heardAt: now.toISOString(), misses: 0 };
}

/** What is known once the server has failed to answer. */
export const missed = (before: Followed): Followed => ({ ...before, misses: before.misses + 1 });

/** Whether to keep asking: while a run or a posting check goes on, and until a server that has stopped answering is back. */
export function keepAsking({ answer, misses }: Followed): boolean {
  return misses > 0 || (answer?.run ? isGoing(answer.run) : false) || answer?.check?.status === "checking";
}

/**
 * Whether the page should fetch the snapshot again: this run has ended with the snapshot refreshed, and the page has
 * not fetched for it yet (`fetchedFor` is the last run it fetched for). However the page first hears of such a run,
 * while it went on or only once it had ended, it fetches once.
 */
export function refreshedRun(fetchedFor: string | null, run: Run | null): boolean {
  return !!run && run.id !== fetchedFor && !isGoing(run) && run.refresh?.status === "done";
}

/**
 * Whether the page should fetch the snapshot again for this posting check: it has ended, so its results are in the
 * snapshot the server answers, and the page has not fetched for it yet (`fetchedFor` is the last check it fetched for).
 */
export function refreshedCheck(fetchedFor: string | null, check: PostingCheck | null): boolean {
  return !!check && check.id !== fetchedFor && check.status === "done";
}

/**
 * What the page shows: the last answer, until JobSleuth has closed. Null before there is either. Closing JobSleuth ends
 * a posting check, which then shows no more.
 */
export function onPage({ answer, heardAt, misses }: Followed): RunAnswer | null {
  if (misses < MISSES_MEAN_CLOSED) return answer;
  const run = answer?.run ?? null;
  return {
    unavailable: "JobSleuth has closed. Start it again to use this.",
    run: run && (run.status === "waiting" ? run : cutOff(run, heardAt, "JobSleuth has closed, which stops the run. Start JobSleuth again.")),
    check: answer?.check?.status === "done" ? answer.check : null,
  };
}
