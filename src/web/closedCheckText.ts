import type { ClosedCheck } from "../shared/closedCheck";

// The words of Check for closed jobs on Job matches (ClosedCheck). Only numbers, fixed words and a site's host name.

export const CHECK_FOR_CLOSED = "Check for closed jobs";
export const STOP_CHECK = "Stop";
/** Always under the button. */
export const CHECK_CAVEAT = "Some sites only show that a job has closed when you're signed in, so this can miss a few.";

/** While a check goes: "Checking 12 of 40…". */
export const checkProgress = ({ done, total }: ClosedCheck) => `Checking ${done} of ${total}…`;

/**
 * How a check ended: what it moved to Hidden jobs, how many it couldn't check, and each site that asked it to slow
 * down. A stopped check says first how far it got.
 */
export function checkEnding({ done, total, closed, unchecked, slowed, stopped }: ClosedCheck): string {
  const sentences = [
    ...(stopped ? [`Stopped after ${done} of ${total}.`] : []),
    closed === 0
      ? "No closed jobs found."
      : closed === 1
        ? "1 job has closed and was moved to Hidden jobs."
        : `${closed} jobs have closed and were moved to Hidden jobs.`,
    ...(unchecked > 0 ? [`${unchecked} couldn't be checked.`] : []),
    ...slowed.map(({ site, skipped }) =>
      `${site} asked us to slow down, so ${skipped} of its jobs ${skipped === 1 ? "wasn't" : "weren't"} checked.`,
    ),
  ];
  return sentences.join(" ");
}

/** What the status line says: the progress while a check goes, its ending once it has; nothing before the first. */
export const checkStatus = (check: ClosedCheck | null) => (check === null ? "" : check.status === "ended" ? checkEnding(check) : checkProgress(check));
