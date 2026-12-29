import { type AttentionContext, needsAttention } from "../shared/attention";
import { type HistoryAnswer, type HistoryQuery, isRunType, type PastRun, type Run, RUN_TYPES, type RunType } from "../shared/run";
import { asRecord } from "./filterAndSortJobs";

// Activity's choices and what the page does with the server's pages of runs. Whether a run needs attention is
// src/shared/attention.ts's, never decided here.

/** Activity's Show (All or Needs attention) and Type (Any or one run type), kept for the session. */
export type ActivityFilters = Pick<HistoryQuery, "show" | "type">;
export const NO_ACTIVITY_FILTERS: ActivityFilters = { show: "all", type: "any" };

/** Type's choices after Any, in the order the owner meets them: find, score, review and draft, remember, change my profile. */
export const TYPE_CHOICES = (["scrape", "rank", "apply", "remember", "change", "add"] as const satisfies readonly RunType[]).map((key) => ({ key, label: RUN_TYPES[key].name }));

/** Saved Activity choices, read back: each field that is not valid falls back to its default. */
export function activityFiltersFrom(value: unknown): ActivityFilters {
  const v = asRecord(value);
  return {
    show: v.show === "attention" ? "attention" : NO_ACTIVITY_FILTERS.show,
    type: isRunType(v.type) ? v.type : NO_ACTIVITY_FILTERS.type,
  };
}

/** Whether the run is one Type lets through. */
const typed = (run: Pick<Run, "type">, filters: ActivityFilters) => filters.type === "any" || run.type === filters.type;

/** Whether the run going on now shows as Activity's first row under the choices. */
export const showLive = (live: Run | null, filters: ActivityFilters, ctx: AttentionContext): live is Run =>
  live !== null && typed(live, filters) && (filters.show === "all" || needsAttention(live, ctx));

/** The server's counts, which are of saved runs, with the run going on now added where it counts. */
export function withLive(counts: HistoryAnswer["counts"], live: Run | null, filters: ActivityFilters, ctx: AttentionContext): HistoryAnswer["counts"] {
  if (live === null || !typed(live, filters)) return counts;
  return { all: counts.all + 1, attention: counts.attention + (needsAttention(live, ctx) ? 1 : 0) };
}

/** What Activity has loaded: the pages read so far, as one answer. */
export type Loaded = Omit<HistoryAnswer, "runs"> & { runs: PastRun[] };

/**
 * A fresh first page laid over what is loaded, once a run ends or the snapshot changes: the fresh runs, then the loaded
 * ones it doesn't hold, in their order, so none is dropped or repeated; under Needs attention, only those that still
 * need it now. Whether there are more stays as loaded once older pages were added; the counts are the fresh ones.
 */
export function mergeFresh(loaded: Loaded, fresh: HistoryAnswer, filters: ActivityFilters, jobs: AttentionContext["jobs"]): Loaded {
  const ids = new Set(fresh.runs.map(({ id }) => id));
  const ctx = { lastFinished: fresh.lastFinished, jobs };
  const runs = [...fresh.runs, ...loaded.runs.filter(({ id }) => !ids.has(id))].filter((run) => filters.show === "all" || needsAttention(run, ctx));
  const olderLoaded = loaded.runs.some(({ id }) => !ids.has(id));
  return { ...fresh, runs, more: olderLoaded ? loaded.more : fresh.more };
}

/** The next page added under what is loaded, leaving out any run already shown. */
export function withOlder(loaded: Loaded, older: HistoryAnswer): Loaded {
  const ids = new Set(loaded.runs.map(({ id }) => id));
  return { ...older, runs: [...loaded.runs, ...older.runs.filter(({ id }) => !ids.has(id))] };
}
