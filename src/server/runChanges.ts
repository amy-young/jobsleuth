import type { RunChanges } from "../shared/run";
import { type Id, type Snapshot, waitingToScore } from "../shared/snapshot";

// What a run changed, by JobSleuth's own count: the exported snapshot just before the run (its baseline, saved with the
// run as it starts) against the one the run's export made. Never read from Claude's report. The exported file as it is,
// hidden jobs included, since hiding is JobSleuth's and no run's.

/** What a run's count needs of the snapshot before it: each job's score and scoring date, how many wait to be scored, and how many are ruled out. */
export interface Baseline {
  jobs: Record<Id, { score: number | null; rankDate: string | null }>;
  waiting: number;
  vetoed: number;
}

export function baselineOf(snapshot: Snapshot): Baseline {
  const jobs: Baseline["jobs"] = {};
  for (const { id, score, rankDate } of snapshot.jobs) jobs[id] = { score, rankDate };
  return { jobs, waiting: waitingToScore(snapshot), vetoed: snapshot.ranking.vetoed };
}

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** A saved baseline, when it has the shape baselineOf gave it; otherwise null, so the run gives no count. */
export function readBaseline(saved: string | null): Baseline | null {
  try {
    const read = JSON.parse(saved ?? "null") as Baseline | null;
    if (typeof read?.jobs !== "object" || read.jobs === null || Array.isArray(read.jobs) || !isCount(read.waiting) || !isCount(read.vetoed)) return null;
    const fits = Object.values(read.jobs as Record<string, unknown>).every((job) => {
      const { score, rankDate } = (job ?? {}) as Record<string, unknown>;
      return (score === null || isCount(score)) && (rankDate === null || typeof rankDate === "string");
    });
    return fits ? read : null;
  } catch {
    return null;
  }
}

/**
 * What the run changed, by its type's tally. Scored: every job with a score now whose score is new, or whose score or
 * scoring date changed, best first by score (ties in the snapshot's order); how many more are ruled out than before;
 * and whether nothing waited to be scored. Found: how many more jobs wait to be scored than before. Never below 0.
 */
export function changesBetween(tally: RunChanges["kind"], before: Baseline, after: Snapshot): RunChanges {
  if (tally === "found") return { kind: "found", count: Math.max(0, waitingToScore(after) - before.waiting) };
  const scored = after.jobs.filter(({ id, score, rankDate }) => {
    if (score === null) return false;
    const was = Object.hasOwn(before.jobs, id) ? before.jobs[id] : undefined;
    return was === undefined || was.score !== score || was.rankDate !== rankDate;
  });
  const jobs = scored.sort((a, b) => b.score! - a.score!).map(({ id }) => id);
  return { kind: "scored", jobs, ruledOut: Math.max(0, after.ranking.vetoed - before.vetoed), nothingWaiting: before.waiting === 0 };
}
