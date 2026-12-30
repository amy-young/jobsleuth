import type { Ask, PastRun, RunStatus, RunType } from "./run";
import { type Job, uncheckedJobs } from "./snapshot";

// Whether a run still needs something from the owner: the one rule, read by the server (Activity's Needs attention
// filter and count, over every saved run) and by the page (the run going on now, and rows already loaded).

/** As much of a run, past or going on now, as the rule reads. `asks` is only a run going on now's. */
export type AttentionRun = Pick<PastRun, "type" | "startedAt" | "changes"> & { status: RunStatus; asks?: readonly Ask[] };

/** Whether the run waits for the owner: at a question or one of JobSleuth's decisions, or with a request on a card. */
export const waitsForOwner = (run: Pick<AttentionRun, "status" | "asks">) =>
  run.status === "waiting" || (run.status === "running" && (run.asks?.length ?? 0) > 0);

/**
 * How many of the jobs a finished Score jobs or Add a job run scored still need the hidden-text check now: those among `jobs`, the
 * snapshot's visible jobs, that uncheckedJobs gives, so a check done since, or a job hidden or gone since, takes them
 * off. 0 for every other run, and when what it scored isn't known.
 */
export function uncheckedScored(run: Pick<AttentionRun, "status" | "changes">, jobs: readonly Pick<Job, "id" | "postingCheck">[]): number {
  if (run.status !== "finished" || run.changes?.kind !== "scored") return 0;
  const ids = new Set(run.changes.jobs);
  return uncheckedJobs(jobs).filter(({ id }) => ids.has(id)).length;
}

/**
 * What the rule reads besides the run: when the latest finished run of each type started (lastFinishedOf, over every
 * saved run), and the snapshot's visible jobs now.
 */
export interface AttentionContext {
  lastFinished: Partial<Record<RunType, string>>;
  jobs: readonly Pick<Job, "id" | "postingCheck">[];
}

/** When the latest finished run of each type started, over the runs given. */
export function lastFinishedOf(runs: readonly Pick<AttentionRun, "type" | "status" | "startedAt">[]): AttentionContext["lastFinished"] {
  const last: AttentionContext["lastFinished"] = {};
  for (const run of runs) {
    const seen = last[run.type];
    if (run.status === "finished" && (seen === undefined || run.startedAt > seen)) last[run.type] = run.startedAt;
  }
  return last;
}

/**
 * Whether a run needs the owner's attention, from current data, so it stops needing it by itself once the thing is done:
 * - it waits for the owner's answer (waitsForOwner), until they answer or end it;
 * - it failed or was interrupted, until a run of the same type that started later has finished;
 * - it is a finished Score jobs or Add a job run some of whose jobs still need the hidden-text check (uncheckedScored), until they
 *   are checked, hidden or gone.
 * Nothing else does: not a stopped run, and not a finished draft, which has its own place on Applications.
 */
export function needsAttention(run: AttentionRun, ctx: AttentionContext): boolean {
  if (waitsForOwner(run)) return true;
  if (run.status === "failed" || run.status === "interrupted") {
    const finished = ctx.lastFinished[run.type];
    return finished === undefined || finished <= run.startedAt;
  }
  return uncheckedScored(run, ctx.jobs) > 0;
}
