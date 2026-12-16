import { HIDE_REASONS, type HideReason, type HideWhy, isOfferedWhy, WHY_CHOICES } from "../shared/hidden";
import type { Job } from "../shared/snapshot";
import { formatExportTime } from "./formatSnapshotDate";

// The words for hiding a match, asking what didn't work, and putting it back, and where focus goes in the Hidden jobs list.

export const HIDE_CLOSED = "This job is closed";
export const NOT_FOR_ME = "Not for me";
export const WHY_QUESTION = "What didn't work? Check all that apply.";
export const WHY_WORDS_LABEL = "Tell Claude more, in your own words";
export const DONE = "Done";
export const SKIP = "Skip";
export const WHY_SAVED = "Saved what didn't work.";
/** Once what didn't work is saved: starts a Remember run, which suggests one change to the search rules. */
export const REMEMBER = "Ask Claude what to remember";
export const UNDO = "Undo";
export const PUT_BACK = "Put back";
export const HIDDEN_JOBS = "Hidden jobs";

/** A job as the hidden list and its notices name it: "Company — Title". */
export const hiddenName = (job: Job) => `${job.company} — ${job.title}`;

/** The card's Not for me button's name: its words first, then which job. */
export const notForMeLabel = (job: Job) => `${NOT_FOR_ME}: ${hiddenName(job)}`;

/**
 * What Done saves, read from the form: every offered choice checked, in the form's order, and the trimmed words; null
 * when there are neither, and Done just closes the box.
 */
export function whyFromForm(data: FormData): HideWhy | null {
  const choices = data.getAll("choices").filter(isOfferedWhy);
  const said = String(data.get("words") ?? "").trim() || null;
  return choices.length === 0 && said === null ? null : { choices, words: said };
}

/** What didn't work, as Hidden jobs shows it: `The company, Pay too low: “…”`, or either part alone. */
export function whyLine({ choices, words }: HideWhy): string {
  const checked = choices.map((key) => WHY_CHOICES[key].words).join(", ");
  return [checked || null, words === null ? null : `“${words}”`].filter((part) => part !== null).join(": ");
}

/** What the notice says once a match is hidden, beside Undo. */
export const hiddenNotice = (job: Job) => `Hidden: ${hiddenName(job)}.`;

/** What is announced once a hidden match is put back from the list. */
export const putBackNotice = (job: Job) => `Put back: ${hiddenName(job)}.`;

/** The link under the match list that opens the Hidden jobs list. */
export const hiddenJobsLink = (count: number) => `${HIDDEN_JOBS} (${count})`;

/**
 * When a job was hidden, in local time, after its reason's word: "Hidden Dec 14, 4:30 PM", or "Checked Dec 14, 4:30 PM"
 * for one Check for closed jobs hid. Just the word when the time can't be read.
 */
export function hiddenWhen(reason: HideReason, hiddenAt: string): string {
  const { when } = HIDE_REASONS[reason];
  const time = formatExportTime(hiddenAt);
  return time === null ? when : `${when} ${time}`;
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
