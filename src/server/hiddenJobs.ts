import type { Database } from "bun:sqlite";
import type { HiddenJob } from "../shared/hidden";
import type { LoadedSnapshot, SnapshotAnswer } from "../shared/snapshot";
import { hiddenRows } from "./db";
import { loadSnapshot } from "./snapshot";

/**
 * The snapshot as the page sees it: hidden jobs taken out of its jobs and out of the ranked closing-soon items that point
 * at them, and listed with their reason, time and what didn't work, when said, in `hidden`. This is the one place that decides which jobs are visible,
 * so every count, the rank and the Top match tag work from the visible jobs without knowing about hiding. A hidden id
 * no longer in the snapshot is in neither list; its row stays, so the job comes back hidden if a later snapshot lists it.
 * Applications, follow-ups, drafts, tracker closing items, stats and ranking are left as the exporter wrote them.
 */
export function withHidden(loaded: LoadedSnapshot, rows: ReturnType<typeof hiddenRows>): LoadedSnapshot {
  const { snapshot } = loaded;
  const byId = new Map(snapshot.jobs.map((job) => [job.id, job]));
  const hidden: HiddenJob[] = rows.flatMap(({ jobId, ...rest }) => {
    const job = byId.get(jobId);
    return job ? [{ job, ...rest }] : [];
  });
  const ids = new Set(hidden.map(({ job }) => job.id));
  return {
    ...loaded,
    snapshot: {
      ...snapshot,
      jobs: snapshot.jobs.filter(({ id }) => !ids.has(id)),
      closingSoon: {
        ...snapshot.closingSoon,
        items: snapshot.closingSoon.items.filter(({ where, jobId }) => !(where === "ranked" && jobId !== null && ids.has(jobId))),
      },
    },
    hidden,
  };
}

/** What GET /api/snapshot answers: the snapshot with hidden jobs taken out (withHidden), or why it can't be used. */
export function snapshotAnswer(db: Database): SnapshotAnswer {
  const answer = loadSnapshot();
  return "problem" in answer ? answer : withHidden(answer, hiddenRows(db));
}
