import { lastFinishedOf, needsAttention } from "../shared/attention";
import { HISTORY_LENGTH, type HistoryAnswer, type HistoryQuery, isRunType } from "../shared/run";
import type { Job } from "../shared/snapshot";
import type { IndexedRun } from "./db";

// Activity's reads of the run history: which page of which runs, and the counts over every saved run.

const KEYS = ["type", "show", "before"];
export const NOT_IN_HISTORY = "That run isn't in the history.";

/** The read a request's query asks for, each key at most once, missing ones at their defaults; or why it isn't one. */
export function historyQuery(params: URLSearchParams): HistoryQuery | { problem: string } {
  for (const key of new Set(params.keys())) {
    if (!KEYS.includes(key) || params.getAll(key).length > 1) return { problem: "That isn't a way to read the history." };
  }
  const type = params.get("type") ?? "any";
  if (type !== "any" && !isRunType(type)) return { problem: "That isn't a type of run." };
  const show = params.get("show") ?? "all";
  if (show !== "all" && show !== "attention") return { problem: "That isn't a way to show the history." };
  const before = params.get("before");
  if (before === "") return { problem: NOT_IN_HISTORY };
  return { type, show, before };
}

/**
 * One page of the history, from its index (every ended run, in the history's order, db.ts's runIndex) and the
 * snapshot's visible jobs now: the ids of up to HISTORY_LENGTH runs that match the query, after the run `before` names
 * (found in the whole index, so it holds even once that run no longer matches); whether more match after them; and the
 * counts and lastFinished HistoryAnswer gives, over the whole index. Ties in start time keep the index's order, so a
 * page edge between them never repeats or drops a run.
 */
export function historyPage(
  index: readonly IndexedRun[],
  query: HistoryQuery,
  jobs: readonly Pick<Job, "id" | "postingCheck">[],
): (Omit<HistoryAnswer, "runs"> & { ids: string[] }) | { problem: string } {
  let start = 0;
  if (query.before !== null) {
    const at = index.findIndex(({ id }) => id === query.before);
    if (at < 0) return { problem: NOT_IN_HISTORY };
    start = at + 1;
  }
  const lastFinished = lastFinishedOf(index);
  const ctx = { lastFinished, jobs };
  const typed = (run: IndexedRun) => query.type === "any" || run.type === query.type;
  const listed = index.slice(start).filter((run) => typed(run) && (query.show === "all" || needsAttention(run, ctx)));
  const all = index.filter(typed);
  return {
    ids: listed.slice(0, HISTORY_LENGTH).map(({ id }) => id),
    more: listed.length > HISTORY_LENGTH,
    counts: { all: all.length, attention: all.filter((run) => needsAttention(run, ctx)).length },
    lastFinished,
  };
}
