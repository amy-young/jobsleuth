import type { Job } from "../shared/snapshot";
import { formatExportTime } from "./formatSnapshotDate";

// The words for hiding a match and putting it back, and where focus goes in the Hidden jobs list.

export const HIDE_CLOSED = "This job is closed";
export const UNDO = "Undo";
export const PUT_BACK = "Put back";
export const HIDDEN_JOBS = "Hidden jobs";

/** A job as the hidden list and its notices name it: "Company — Title". */
export const hiddenName = (job: Job) => `${job.company} — ${job.title}`;

/** What the notice says once a match is hidden, beside Undo. */
export const hiddenNotice = (job: Job) => `Hidden: ${hiddenName(job)}.`;

/** What is announced once a hidden match is put back from the list. */
export const putBackNotice = (job: Job) => `Put back: ${hiddenName(job)}.`;

/** The link under the match list that opens the Hidden jobs list. */
export const hiddenJobsLink = (count: number) => `${HIDDEN_JOBS} (${count})`;

/** When a job was hidden, in local time ("Hidden Dec 14, 4:30 PM"); just "Hidden" when the time can't be read. */
export function hiddenWhen(hiddenAt: string): string {
  const time = formatExportTime(hiddenAt);
  return time === null ? "Hidden" : `Hidden ${time}`;
}

/** Whether the Undo notice for this job still stands: only while the job isn't among the visible ones again. */
export const undoStands = (jobId: string, visible: readonly Job[]) => !visible.some((job) => job.id === jobId);

/**
 * Which entry's Put back takes focus once this one is put back: the next entry's, else the one before; null when it was
 * the last, and focus goes to the job's card instead.
 */
export function afterPutBackFocus(ids: readonly string[], removedId: string): string | null {
  const at = ids.indexOf(removedId);
  if (at === -1) return null;
  return ids[at + 1] ?? ids[at - 1] ?? null;
}
